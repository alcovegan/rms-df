# Обмен с iiko: какой API и кто кого опрашивает

Собрано 2026-12-24 для выбора API, который будет имитировать учебная касса. Здесь факты, а не решения. «Подтверждено» означает «так написано в документации iiko»; на настоящей iiko ничего не проверялось. Точные форматы запросов и ответов — в `iiko-wire-format.md`. Уже известное о приказах и внешнем меню — в `iiko-rkeeper-network-model.md` и `delivery-channels.md`.

## Коротко

- Есть два серверных API. **iikoServer API** (`/resto/api`) работает с сервером заведения или сети: отчёты, смены, меню, приказы, сотрудники. **iikoCloud API** (`api-ru.iiko.services`) работает с заказами доставки, внешним меню и стоп-листом [1][2].
- В спецификации iikoCloud API теперь есть и учётные методы: OLAP-отчёты, номенклатура, сотрудники, склад, события [2]. Обзорная статья их не упоминает [1].
- Продажи зала документация позволяет получить только опросом. Уведомления есть лишь о заказах, известных iikoCloud API; заказы на стол, созданные на кассе, туда не уходят [3][4].
- Пути, который даёт сразу все продажи и неизменный номер чека и строки, в документации не нашёл.
- Цены записывают приказом через iikoServer API [5]. В iikoCloud API нашёл только чтение цен продажи [2].

## 1. Продажи и возвраты

### Какие есть пути

| | OLAP по продажам | Кассовые смены | Заказы iikoCloud API |
|---|---|---|---|
| Где | iikoServer `POST /resto/api/v2/reports/olap` [6]; iikoCloud `/api/reporting/v1/olap/get` [2] | iikoServer `GET /resto/api/v2/cashshifts/list` [7] | `/api/1/deliveries/by_revision`, `/by_id`, `/api/1/order/by_id` [2] |
| Кто начинает | Мы опрашиваем | Мы опрашиваем, можно с номера ревизии [7] | Доставки: вебхук к нам или наш опрос с ревизии. Заказы на стол: вебхук или запрос по номеру заказа и столу [2][4] |
| Что входит | Продажи по строкам и группам | Только итоги смены | Доставки, в том числе созданные на кассе [8]; заказы на стол, созданные через API [3] |

Четвёртый путь — журнал событий, тоже опрос. iikoServer: `/resto/api/events` с номера ревизии, с отбором по типу события и номеру заказа; `/resto/api/events/sessions` отдаёт открытие и закрытие смен [45]. Событие может прийти повторно, но его UUID уникален и годится как ключ [45]. iikoCloud API: `/api/platform/v1/events/list` с номера ревизии [2]. Какие события и поля заказа там есть, в документации не перечислено.

Заказ на стол с кассы можно вытолкнуть в iikoCloud API отдельным вызовом, но только пока он не закрыт. Иначе такие заказы доступны только плагину на самой кассе [3].

### Что видно

Имена полей OLAP взяты из статьи о версии 1 [9], смысл — из руководства [10]. Настоящий список зависит от версии сервера, его отдаёт метод `columns` [2][6]. Поля, у которых в документации есть только русское название, даны в кавычках.

| Данные | OLAP по продажам [9][10] | Заказы iikoCloud API [2] |
|---|---|---|
| Номер чека | `OrderNum`, «номер чека внутри кассовой смены» [10]. Бывает ли он пустым, не сказано. Нет номера у нефискального чека, но это про другое поле, «Номера фиск. чеков» [10]. Нумерацию можно сбрасывать каждую смену [11]. `UniqOrderId` — это количество чеков, а не номер | `id`, `posId`, `number` |
| Номер строки | Не найдено | `positionId`, уникален во всей системе; поле необязательное |
| Смена | `SessionNum`, учётный день `OpenDate.Typed` | Не найдено |
| Официант | `OrderWaiter.Name` — кто создал заказ, `WaiterName` — кто добавил блюдо, `Cashier` — кассир | `waiter` у заказа на стол, `operator` у доставки |
| Юрлицо | `JurName` | Не найдено |
| Канал | `OrderType`, `OriginName`, `PriceCategory`; «Внешний номер заказа» — номер у агрегатора | `orderType`, `sourceKey`, `priceCategory` (с версии 9.0.5), `externalNumber` |
| Скидка | `DiscountSum`, `OrderDiscount.Type` | `discounts` с суммой по строкам (с версии 8.5.6) |
| Размер | «Размер блюда» | `size` |
| Добавка | `DishType` = MODIFIER, `SoldWithDish` — с каким блюдом продана | `modifiers` с количеством, ценой и `defaultAmount` |
| Возврат | `Storned`, `DishReturnSum` | Отдельного признака не найдено |
| Удалённая строка | `DeletedWithWriteoff`: без списания, со списанием, не удалено [12] | `deleted` с причиной |
| Курьер | «Курьер» или «Самовывоз»; в отчёте по доставкам `Delivery.Courier` | `courierInfo`, `externalCourierService` |
| Зона | «Зона доставки» | `deliveryZone`, название |
| Стоимость доставки | Отдельного поля не найдено | Отдельного поля не найдено. В настройках зон есть позиция меню «услуга доставки» и флаг «добавлять стоимость в заказ» |

### Смена

- Список смен отдаёт номер, время открытия и закрытия, статус, `payOrders` (сумма заказов со скидкой), наличные, карты, внесения и изъятия [7]. Количества чеков и юрлица в нём нет. Количество даёт OLAP с группировкой по `SessionNum`: `UniqOrderId` считает чеки вместе со сторнированными, `UniqOrderId.OrdersCount` — заказы без отменённых [9][10].
- Есть фильтр по открытым сменам [7]. Отчёт по чекам в iikoOffice строится и по открытой смене [13]. Вывод: продажи попадают на сервер до закрытия смены.
- Касса работает без связи с сервером [14] и держит очередь отправки на него [15]. Вывод: сервер может узнать о продаже позже.
- Уведомления о закрытии кассовой смены нет. Вебхук о личной смене — другое событие [4].
- Если смену открыли позже конца учётного дня, она относится к следующему дню. По умолчанию учётный день кончается в 23:00, это настраивается [16].

### Возврат и списание

- На кассе есть частичный возврат со списанием («гостю не понравилось») и без списания («добавили по ошибке»). Его различает кнопка «На склад». Возврат возможен и после закрытия смены [17].
- Возврат создаёт документ «Возврат от покупателя». Если «На склад» не выбрано, движения по складу нет: списание при продаже остаётся в силе [18].
- iikoCloud API отдаёт такие документы опросом: `/api/inventory/v1/incoming_returned_invoice/list` и `/get`. Поле `processingMode`: вернуть блюдо, вернуть ингредиенты, не возвращать на склад [2]. Вывод: это тот же документ, режимы совпадают по смыслу. Номера чека или смены среди полей нет.
- Это не то же самое, что удаление блюда из заказа: у него своя причина и своё поле `DeletedWithWriteoff` [9][19].

### Отказ от ингредиента

- Если ингредиент заведён модификатором, отказ — это удалённая строка модификатора. Он не списывается, цена может не меняться [20].
- Другой способ — модификатор-пожелание «без лаврового листа» [20] или текстовый комментарий [21].
- Отдельного признака «отказался» в выгрузке не найдено. В iikoCloud API количество модификатора можно сравнить с `defaultAmount` [2].

### Два юрлица в одном счёте

- Одна касса работает с двумя фискальными регистраторами разных юрлиц. Делить можно по месту приготовления блюда или по типу заказа, но не одновременно [22].
- При делении по месту приготовления заказ распадается на две части, каждая печатается на своём регистраторе. Кассиру можно разрешить не делить заказ [23].
- Открываются две кассовые смены, по числу регистраторов [23][24].
- В OLAP кроме `JurName` есть касса `CashRegisterName` и «Серийный номер ФР» [9][10].

### Ограничения

- iikoServer: запросы строго по одному, период не больше месяца, лучше день или неделя, в OLAP рекомендуют не больше 7 полей [25]. Фильтр по дате обязателен [6].
- OLAP в iikoCloud API: произвольный период не больше 31 дня [2].
- iikoCloud API: лимит на группу методов, обычно за 1 минуту, при превышении ответ 429. Числа указаны только для лояльности и комбо [26].
- Опрос доставок по ревизии — не глубже 3 часов. Доставки гарантированно доступны 7 дней [2], хранятся 90 дней [8].
- Вебхук: один адрес на организацию, при неудаче повтор каждые 10 минут в течение часа [4]. Ответить нужно кодом 200 за 3 секунды. Если неудачны от 10% запросов, адрес блокируют: на 15 минут, час, 12 часов, затем окончательно [27].

## 2. Меню и цены

### Чем записывать

| Что | iikoServer API | iikoCloud API [2] |
|---|---|---|
| Блюдо, модификатор | `POST /resto/api/v2/entities/products/save`, `/update` [28] | `/api/nomenclature/v2/product/create`, `/update` |
| Размеры | `/resto/api/v2/entities/productScales/save`, `/update` [29] | `/api/nomenclature/v1/product-scale/create`, `/update` |
| Цена и продажа по заведениям | `POST /resto/api/v2/documents/menuChange` [5] | Не найдено. В описании чтения цен сказано, что приказы пишет «отдельный метод», но в спецификации его нет |
| Ценовая категория | Найдено только чтение [30] | Только чтение |
| Комбо | Не найдено | Только чтение. Комбо заводят в iikoCard [31] |

- Строка приказа — это заведение, блюдо, размер, цена и список ценовых категорий. Для категории можно задать свою цену или исключить блюдо [5].
- На одну дату нельзя создать два базовых приказа на одинаковые позиции [32].
- Приказ с сегодняшней датой ещё можно менять, со вчерашней — только дату окончания [5].
- В сети приказы создают в iikoChain, а не в заведении. Приказ заведения на ту же дату после обмена отменяется [33].

### Как узнать, что принято

- iikoServer отвечает сразу: `result` SUCCESS или ERROR, `errors` с кодом и полем, сохранённый объект [5][28]. Пример отказа есть для блюда, для приказа не найден.
- Ошибки прав, лицензии и бизнес-правил приходят кодами 403 и 409 с текстом [34].
- iikoCloud API отвечает 201 на создание и 200 на изменение. В списке блюд изменение появляется позже, до 15 минут [2].
- Действующие цены можно прочитать обратно: `GET /resto/api/v2/price` [35] или `/api/inventory/v1/price-list/list` [2], оба с номера ревизии.

**Вывод: это подтверждение сервера, а не кассы.** Метода или события «касса получила цену» в документации не найдено.

### Когда доходит до кассы

- Прейскурант передаётся в кассу автоматически и действует с указанной даты после начала учётного дня [32], по умолчанию с 06:00 [16].
- Срок передачи цен не указан. Для ставки НДС сказано: до 5000 позиций — до 10 минут [36].
- Из iikoChain в заведения приказы идут через репликацию [33]. Её статус по каждому заведению можно запросить [37].
- Во внешнее меню версии 3 цены из ценовых категорий попадают раз в 6–20 минут, нужна версия сервера 9.2.7 [38].

## 3. Первичная загрузка

- **Блюда и модификаторы:** `/resto/api/v2/entities/products/list`, с фильтром по типу и ревизии. Модификаторы из схемы модификаторов в ответ не входят [28]. В iikoCloud API — `/api/nomenclature/v2/product/list`, до 1000 записей на страницу [2].
- **Размеры:** `/resto/api/v2/entities/productScales` [29].
- **Цены:** `/resto/api/v2/price` [35].
- **Готовое меню канала:** `/api/2/menu` даёт список внешних меню и ценовых категорий, `/api/menu/v3/by_id` — само меню с ценами категории [2].
- **Комбо:** `/api/1/combo` [2].
- **Сотрудники:** `/resto/api/employees` в XML, с удалёнными по запросу, есть дата увольнения `fireDate` [39]; должности — `/resto/api/employees/roles` [40]. В iikoCloud API — `/api/employees/v1/employee/list` с признаком увольнения [2].
- **Структура:** `/resto/api/corporation/departments` отдаёт юрлица, заведения и склады [41].

## 4. Вход и лицензии

| | iikoServer API | iikoCloud API |
|---|---|---|
| Вход | Логин и SHA1 пароля сотрудника [42] | Ключ заведения, `appId` и `clientSecret` приложения с портала разработчика [2][43] |
| Токен | 1 час, не продлевается [42] | 1 час [2] |
| Лицензия | Каждый токен занимает место до выхода или истечения. Мест нет — ответ 403 [42] | Входит во все облачные тарифы [44] |

- С 30.01.2027 старый вход в iikoServer API с паролем в адресе перестаёт работать [42].
- Число свободных мест можно запросить по номеру модуля лицензии [34]. Для журнала событий нужен отдельный модуль 2200 [45].
- iikoServer ставят на компьютер в заведении или используют облачный. К облачному подключаются по HTTPS, порт 443 [46]. Адрес сервера демо-стенда имеет вид `https://….iiko.it/resto` [50].
- Локальная версия iiko снята с поддержки 01.07.2025 [47].
- С 01.01.2026 iikoCloud API не поддерживается для локальной iiko и для серверов не на хостинге iiko [47]. iikoServer API это не затронуло [38].
- Методы отчётов iikoCloud API зависят от сервера заведения: среди ошибок есть «RMS не ответил вовремя» [2].
- Для разработки iiko даёт бесплатный демо-стенд с сервером, кассой и лицензиями, по анкете [48].

### Что отключают

- `/api/1/access_token` и `/api/1/nomenclature` отключены 01.11.2026. `/api/2/menu/by_id` отключат 15.01.2027, замена — `/api/menu/v3/by_id` [47].

## Противоречия в документации

- «iikoCloud API не работает с ценовыми категориями и временными приказами» [8], но в спецификации есть `priceCategoryId` у меню и `priceCategory` у заказа [2].
- «Текущая версия работает только с заказами доставки» [44], но в спецификации есть заказы на стол [2].
- Учётный день «совпадает с календарным» [49], но в настройках у него своё начало и конец [16].

## Не подтверждено

- Есть ли в OLAP поле с неизменным номером заказа или строки. В описаниях iiko его нет, но полный список отдаёт только сервер. В чужой записи ответа `columns` есть `UniqOrderId.Id` «ID заказа» и `ItemSaleEvent.Id` «ID позиции заказа» [51]. С какой версии сервера они есть и меняются ли со временем, неизвестно. Проверить методом `columns` на демо-стенде.
- Бывает ли пустым `OrderNum` и что тогда приходит: `null`, ноль или ничего. В описании поля об этом ни слова [10].
- Какие события заказов есть в журнале и есть ли в них состав чека и неизменный номер. Проверить методом `metadata`.
- Есть ли в OLAP данные открытой смены и заполнен ли у неё `payOrders`. Прямо это не сказано.
- К какой смене относится возврат по чеку из закрытой смены и как он выглядит в OLAP.
- Как связать «Возврат от покупателя» с исходным чеком.
- Меняется ли `JurName` внутри одного счёта, разделённого на два регистратора.
- Как быстро новая цена доходит до кассы и что будет, если касса не на связи.
- Как выглядит отказ на приказ о ценах.
- Как создать комбо, ценовую категорию или схему модификаторов извне.
- Какие тарифы и лицензии нужны для учётных методов iikoCloud API и с какой версии сервера они работают.
- Сколько мест даёт лицензия iikoServer API.
- Доступен ли снаружи сервер, который стоит в заведении.
- Числовые лимиты запросов iikoCloud API для заказов, отчётов и номенклатуры.
- Документация плагинов для кассы (iikoFront API) не изучалась.

## Источники

1. https://ru.iiko.help/articles/api-documentations/obzor-platformy-iikoapi
2. https://api-ru.iiko.services/docs, спецификация: https://api-ru.iiko.services/api-docs/docs (скачана 2026-12-24)
3. https://ru.iiko.help/articles/api-documentations/rabota-s-zakazom-na-stol
4. https://ru.iiko.help/articles/api-documentations/podklyuchenie-veb-khukov
5. https://ru.iiko.help/articles/api-documentations/prikazy
6. https://ru.iiko.help/articles/api-documentations/olap-otchety-v2
7. https://ru.iiko.help/articles/api-documentations/kassovye-smeny-v2
8. https://ru.iiko.help/articles/api-documentations/obschie-printsipy-raboty
9. https://ru.iiko.help/articles/api-documentations/olap-otchety-v1
10. https://ru.iiko.help/articles/iikooffice-9-x/olap-sales
11. https://ru.iiko.help/articles/iikooffice-9-x/topic-252
12. https://ru.iiko.help/articles/api-documentations/kody-bazovykh-tipov
13. https://ru.iiko.help/articles/iikooffice-9-x/topic-108
14. https://ru.iiko.help/articles/iikooffice-9-x/topic-265
15. https://ru.iiko.help/articles/iikofront-9-x/topic-40
16. https://ru.iiko.help/articles/iikooffice-9-x/topic-254
17. https://ru.iiko.help/articles/iikofront-9-x/topic-38
18. https://ru.iiko.help/articles/iikooffice-9-x/topic-238
19. https://ru.iiko.help/articles/iikooffice-9-x/topic-104
20. https://ru.iiko.help/articles/iikofront-9-x/topic-52
21. https://ru.iiko.help/articles/iikofront-9-x/topic-33
22. https://ru.iiko.help/articles/how-to-iiko/2-fr
23. https://ru.iiko.help/articles/how-to-iiko/2-fr-bluda
24. https://ru.iiko.help/articles/how-to-iiko/2-fr-zakazy
25. https://ru.iiko.help/articles/api-documentations/ogranicheniya-i-rekomendatsii
26. https://ru.iiko.help/articles/api-documentations/ogranichenie-i-limity
27. https://ru.iiko.help/articles/api-documentations/ogranicheniya-veb-hukov
28. https://ru.iiko.help/articles/api-documentations/elementy-nomenklatury
29. https://ru.iiko.help/articles/api-documentations/rabota-so-shkaloy-i-razmerami
30. https://ru.iiko.help/articles/api-documentations/tsenovye-kategorii
31. https://ru.iiko.help/articles/api-documentations/rabota-s-kombo-blyudami
32. https://ru.iiko.help/articles/iikooffice-9-x/topic-801
33. https://ru.iiko.help/articles/iikochain-9-2/topic-801
34. https://ru.iiko.help/articles/api-documentations/opisanie-oshibok
35. https://ru.iiko.help/articles/api-documentations/tseny-zadannye-prikazami
36. https://ru.iiko.help/articles/iikooffice-9-x/topic-247
37. https://ru.iiko.help/articles/api-documentations/statusy-replikatsii
38. https://ru.iiko.help/articles/api-documentations/api-novosti
39. https://ru.iiko.help/articles/api-documentations/rabota-s-dannymi-sotrudnikovv
40. https://ru.iiko.help/articles/api-documentations/rabota-s-dannymi-dolzhnostey
41. https://ru.iiko.help/articles/api-documentations/korporatsii
42. https://ru.iiko.help/articles/api-documentations/avtorizatsiya
43. https://ru.iiko.help/articles/api-documentations/polucheniyu-dostupa-k-api
44. https://ru.iiko.help/articles/api-documentations/obschee-opisanie-i-vozmozhnosti
45. https://ru.iiko.help/articles/api-documentations/sobytiya
46. https://ru.iiko.help/articles/iikooffice-9-x/install-iiko
47. https://ru.iiko.help/articles/releasenotes/versions-support
48. https://ru.iiko.help/articles/api-documentations/voprosy-i-otvety
49. https://ru.iiko.help/articles/iikooffice-9-x/topic-3
50. https://ru.iiko.help/articles/api-documentations/kak-ustanovit-demo-stend
51. Не документация iiko, а запись ответа сервера в чужом репозитории: https://github.com/wwworm666/beer-abc-analysis/blob/eff41e7a40a1dc32607907ca0f985f1d69dd675f/data/cache/olap_fields_SALES.json
