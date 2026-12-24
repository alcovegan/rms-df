# Формат iikoServer API: что повторяет учебная касса

Пояснения здесь на английском, цитаты из документации iiko и примеры — как в источнике.

Collected 2026-12-24 from the documentation, facts only. Nothing was tested against a real iiko server. What the exchange looks like as a whole: `iiko-api-exchange.md`.

**Marks:** `[DOC+EX]` documented with an example · `[DOC]` documented, no example · `[NOT DOC]` not documented; the closest thing is named.
**Tiers:** only ru.iiko.help iikoServer pages count as "documented". `3RD:` = iikoCloud / iikoWeb docs (another iiko API) or third-party code. It is a hint, never proof.
**URL prefix:** `H/` = `https://ru.iiko.help/articles/api-documentations/`. The portal says it will be switched off on 2027-04-01; the replacement is https://howto.iiko.help/.

## 0. Read this first

1. **"A receipt without a number" is not documented for `OrderNum`.** The sentence «Номер чека отсутствует - чек был нефискальным» belongs to the field «Номера фиск. чеков» (`FiscalChequeNumber`, 3RD name). `OrderNum` = «Номер чека»: «Номер чека внутри кассовой смены», with no word about it being empty. Source: https://ru.iiko.help/articles/iikooffice-9-x/olap-sales
2. **OLAP may have an order id and a line id.** 3RD: a recorded `columns` answer for SALES (279 fields, committed 2025-12-22) contains `UniqOrderId.Id` «ID заказа», `ItemSaleEvent.Id` «ID позиции заказа», `SessionID` «ID кассовой смены», `DishId` «ID блюда». The iiko pages list none of them, but the `columns` method is declared the source of field names. ADR 0006 says a receipt has no permanent number. That fits `OrderNum`; whether `UniqOrderId.Id` stays the same over time, and in which server versions it exists, is unknown. To confirm: call `columns` on a demo stand. Source: https://github.com/wwworm666/beer-abc-analysis/blob/eff41e7a40a1dc32607907ca0f985f1d69dd675f/data/cache/olap_fields_SALES.json
3. **Two concurrent requests, a too long period, an unknown field, a missing date filter:** the iikoServer response is not documented for any of them (§4).

## 1. Login and logout

Source for the whole section: H/avtorizatsiya (updated 12/15/2026).

### What stops on 2027-01-30 [DOC]

- Top box: «С 30.01.2027 GET /resto/api/auth и POST /resto/api/auth с передачей login и pass в URL работать не будут.»
- Box under the old way: «После этой даты авторизация с передачей login, pass и key в URL работать не будет.»
- The two sentences differ on `key`. Whether `?key=` on *other* methods stops working is not said. The new way says «Не передавайте учётные данные и токен в URL (?login=, ?pass=, ?key=)», yet every OLAP page still shows `?key=`.
- «Префикс /resto/api обязателен.» The default port is an unfilled placeholder in the docs («⟨порт⟩»); examples use `localhost:8080`.

### Login, new way [DOC+EX]

`POST /resto/api/auth`, header `Content-Type: application/x-www-form-urlencoded` (required), fields **in the body**:

| Field | Type | Required | Quote |
|---|---|---|---|
| `login` | string | yes | «Логин пользователя» |
| `pass` | string | yes | «SHA1-хеш пароля: 40 hex-символов в нижнем регистре. Хеш считается от пароля в кодировке UTF-8 без перевода строки» |
| `licenseRequestId` | UUID | no | «Если повторить авторизацию с тем же значением, сервер вернёт уже выданный токен и не займёт новый слот лицензии» |

```
POST /resto/api/auth HTTP/1.1
Host: localhost:8080
Content-Type: application/x-www-form-urlencoded

login=admin&pass=<sha1-хеш пароля>
```

Answer: «200 OK, тело text/plain: токен в формате UUID без кавычек», plus `Set-Cookie: key=<token>`:

```
b354d18c-3d3a-e1a6-c3b9-9ef7b5055318
```

3RD: one client strips a `<string>…</string>` wrapper from the token (old GET login). The docs do not mention it.

### Passing the token

- `Cookie: key=<токен>` in every request except login. [DOC+EX for logout]
- «Для POST-запросов с телом application/x-www-form-urlencoded токен также можно передать полем формы key.» [DOC+EX for logout]. So not for OLAP, whose body is JSON.
- Query parameter `?key=`: the old way, in all OLAP examples. [DOC+EX]
- `Authorization` header: not mentioned. [NOT DOC]

### Lifetime [DOC]

- «Токен действует 1 час с момента получения. Запросы с токеном этот срок не продлевают.»
- «По истечении часа сервер освобождает слот лицензии, а запросы с этим токеном возвращают 401 (Token is expired or invalid). Проверка выполняется периодически, поэтому токен может перестать действовать на несколько секунд позже.»
- After a server restart: «401 (API access token expired)». After logout the token is dead too.
- Advice: new token after ~55 min, log out the old one first, «чтобы не занимать два слота лицензии одновременно».
- «Каждый полученный токен занимает один слот лицензии REST API до выхода или до истечения токена.»
- Client rule: 401 on a request → log in again, retry once. 401 from `/auth` itself → do not retry.

### Login errors [DOC]

«Тело ответа с ошибкой — текст (text/plain), язык сообщения зависит от настроек сервера.» Use the code, log the text.

| Code | Body text | Cause |
|---|---|---|
| 400 | `Invalid UUID string: <значение>` | `licenseRequestId` is not a UUID |
| 401 | `Не указан логин` | `login` missing or empty |
| 401 | `Не указан hash пароля` | `pass` missing or empty |
| 401 | `Не указан пароль` | hash of an empty string |
| 401 | `Неверный логин или пароль` | **wrong login or password** |
| 401 | `Пользователь '<имя>' удален из системы. Вход невозможен` | deleted user |
| 401 | `Пользователь '<имя>' не является сотрудником или ему не назначена должность. Вход невозможен` | not an employee |
| 401 | `Срок действия пароля для пользователя '<имя>' истек` | password expired |
| 403 | `License enhancement is required: no connections available for module <модуль>` | **no free licence slot** |

What `<модуль>` looks like for the REST API is not documented. Free slots: `GET /resto/api/licence/info?moduleId=28008806` (H/opisanie-oshibok); the answer body and which module that number is are not given. The number of slots a licence gives is not documented.

### Logout [DOC+EX for requests]

`POST /resto/api/logout` (token in cookie or form field `key`) or `GET /resto/api/logout` (new way: cookie only).

```
curl -X POST "https://localhost:8080/resto/api/logout" \
  --cookie "key=b354d18c-3d3a-e1a6-c3b9-9ef7b5055318"
```

- Answer: «200 OK, тело text/plain: Connection released: <идентификатор подключения>», `Set-Cookie: key=; Max-Age=0`.
- Errors: 400 «Токен в неверном формате»; 401 «Токен не передан, истёк или недействителен». Texts are not given.
- The old-way section says logout returns «Строка-токен, полученная при авторизации». This contradicts the new text.

## 2. Cash shifts (v2, JSON)

Source: H/kassovye-smeny-v2 (updated 11/30/2026). No v1 list of shifts was found on the pages read; the nearest older one is `GET /resto/api/events/sessions` (end of this section).

### List: `GET /resto/api/v2/cashshifts/list` — parameters [DOC], response [DOC+EX]

No example request URL is given.

| Parameter | Format | Quote |
|---|---|---|
| `openDateFrom` | YYYY-MM-DD | «Период открытия смены ''с'' (входит в интервал).» |
| `openDateTo` | YYYY-MM-DD | «…''по'' (входит в интервал).» **Inclusive**, unlike OLAP |
| `departmentId` | UUID | «Список ТП, если пуст, то фильтра нет.» How several are passed is not said |
| `groupId` | UUID | «Список групп секций, если пуст, то фильтра нет.» |
| `status` | enum | «Фильтр по статусу. **Не может быть пустым.**» |
| `revisionFrom` | number, -1 | «ревизия объекта > revisionFrom», default -1, since 6.4. The response carries no revision, so the next value is unknown |

`status`: `ANY` Любая · `OPEN` Открытая · `CLOSED` Закрытая · `ACCEPTED` Принята · `UNACCEPTED` Не принята · `HASWARNINGS` Подозрительная. These are *filter* values; the page does not list the values of the response field separately.

Response: a **bare JSON array**, no envelope. Verbatim (three shifts):

```json
[
   {
      "id":"1c81b65a-1b8a-428f-8a74-2c994a928a86",
      "sessionNumber":583,
      "fiscalNumber":1003,
      "cashRegNumber":1,
      "cashRegSerial":"115744 ",
      "openDate":"2017-02-21T09:56:32.937",
      "closeDate":"2017-02-21T22:28:18.63",
      "acceptDate":null,
      "managerId":"173f155b-48e5-4da0-a9e7-3caa58cfa9d0",
      "responsibleUser":"173f155b-48e5-4da0-a9e7-3caa58cfa9d0",
      "sessionStartCash":0,
      "payOrders":21351,
      "sumWriteoffOrders":0,
      "salesCash":9787,
      "salesCredit":0,
      "salesCard":11564,
      "payIn":2000,
      "payOut":0,
      "payIncome":-11787,
      "cashRemain":0,
      "cashDiff":-11787,
      "sessionStatus":"UNACCEPTED",
      "conception":"bd6daa35-12ce-4117-af8f-816d99720eeb",
      "pointOfSale":"1b17ee6b-c499-4916-9347-fe854d3067b4"
   },
   {
      "id":"43aab17c-ab23-4d5a-91f0-9fa39fac8612",
      "sessionNumber":145,
      "fiscalNumber":306,
      "cashRegNumber":3,
      "cashRegSerial":"115731 ",
      "openDate":"2017-02-21T10:00:51.733",
      "closeDate":"2017-02-21T23:16:59.13",
      "acceptDate":null,
      "managerId":"173f155b-48e5-4da0-a9e7-3caa58cfa9d0",
      "responsibleUser":"173f155b-48e5-4da0-a9e7-3caa58cfa9d0",
      "sessionStartCash":0,
      "payOrders":34885,
      "sumWriteoffOrders":0,
      "salesCash":0,
      "salesCredit":0,
      "salesCard":34885,
      "payIn":0,
      "payOut":0,
      "payIncome":0,
      "cashRemain":0,
      "cashDiff":0,
      "sessionStatus":"UNACCEPTED",
      "conception":"bd6daa35-12ce-4117-af8f-816d99720eeb",
      "pointOfSale":"e49cda0d-f3b1-4a8a-901e-7c44ee09c5a2"
   },
   {
      "id":"f67fea0a-90d4-427c-ac3d-b82c1582f7f9",
      "sessionNumber":1,
      "fiscalNumber":null,
      "cashRegNumber":998,
      "cashRegSerial":null,
      "openDate":"2017-05-03T14:07:44.11",
      "closeDate":"2017-05-03T14:08:57.307",
      "acceptDate":"2017-05-24T11:55:13.907",
      "managerId":"2c6f7e76-2fee-473e-879e-4c4c2faaa032",
      "responsibleUser":"2c6f7e76-2fee-473e-879e-4c4c2faaa032",
      "sessionStartCash":0,
      "payOrders":2660,
      "sumWriteoffOrders":0,
      "salesCash":2660,
      "salesCredit":0,
      "salesCard":0,
      "payIn":0,
      "payOut":0,
      "payIncome":-2660,
      "cashRemain":0,
      "cashDiff":-2660,
      "sessionStatus":"HASWARNINGS",
      "conception":null,
      "pointOfSale":"4138237d-c4db-4bfb-b52e-18e1bb4f12e5"
   }
]
```

Fields. The page has no type column; types below are **read off the example**.

| Field | Type seen | Meaning (quote) |
|---|---|---|
| `id` | UUID string | «Id смены» |
| `sessionNumber` | integer | «Номер кассовый смены (в нумерации фронта)». Two tills have their own counters: 583 and 145 on the same day |
| `fiscalNumber` | integer / null | «Фискальный номер смены (с ФРа)» |
| `cashRegNumber` | integer | «Номер ФРа (в нумерации iiko)» |
| `cashRegSerial` | string / null | «Серийный номер ФРа». Trailing space in the example |
| `openDate`, `closeDate` | datetime string | «Дата открытия / закрытия смены» |
| `acceptDate` | datetime / null | «null --- смена не принята» |
| `managerId` | UUID | «Ответственный менеджер» |
| `responsibleUser` | UUID | «Ответственный кассир» |
| `sessionStartCash` | number | «Остаток в кассе на начало дня» |
| `payOrders` | number | «Сумма всех заказов с учётом скидки». In all three rows = cash + credit + card |
| `sumWriteoffOrders` | number | «Сумма заказов, закрытых за счет заведения» |
| `salesCash` / `salesCredit` / `salesCard` | number | «Сумма продаж за наличные / в кредит / по картам» |
| `payIn` | number | «Сумма всех внесений» |
| `payOut` | number | «Сумма всех изъятий, без учета изъятий в конце смены» |
| `payIncome` | number, negative in example | «Сумма изъятия в конце смены» |
| `cashRemain` | number | «Остаток в кассе после закрытия смены» |
| `cashDiff` | number | «Общее расхождение сумм книжных и фактических» |
| `sessionStatus` | enum string | «Статус смены». Seen: `UNACCEPTED`, `HASWARNINGS` |
| `conception` | UUID / null | «Концепция…» |
| `pointOfSale` | UUID | «Точка продаж данной кассовой смены» |

There is no accounting day, receipt count or legal entity in the list.

**Table vs example spelling:** the table prints `salesCerdit` and `sessionStaus`, the examples print `salesCredit` and `sessionStatus`.

- Date format [DOC+EX]: no offset, fraction with trailing zeros cut (`.63`, `.11`).
- **Time zone** [NOT DOC]. Closest: event journal XML has an offset (`2021-12-31T19:24:29.033+03:00`, H/sobytiya). 3RD iikoWeb: OLAP `dateFrom` is «in TZ of the store».
- **Sort order** [NOT DOC]. The example happens to be ascending by `openDate`.
- **Open shift** [NOT DOC]: no example. Whether `closeDate` is null or absent, whether `sessionStatus` is `OPEN`, and whether `payOrders` is filled are all unknown. Closest: `acceptDate` is explicitly `null` when unset.
- **Empty list, bad date, missing `status`** [NOT DOC]. General 400 example: `Wrong date format: 2019-0513 15:26` (H/opisanie-oshibok).

### One shift: `GET /resto/api/v2/cashshifts/byId/{sessionId}` [DOC+EX], since 5.4

Request: `https://localhost:8080/resto/api/v2/cashshifts/byId/1c81b65a-1b8a-428f-8a74-2c994a928a86`

Same object as in the list, not wrapped in an array. In the example (shift `1c81b65a-…`) the manager key is **`"manager"`**, while the table on the same page says `managerId`. Unknown id: not documented (general 404 «Объект не найден»).

### Payments of a shift: `GET /resto/api/v2/cashshifts/payments/list/{sessionId}` [DOC+EX], since 5.4

Parameter `hideAccepted` = true/false. Only non-cash payments, pay-ins and pay-outs. No receipts, no dishes.

```
https://localhost:8080/resto/api/v2/cashshifts/payments/list/f67fea0a-90d4-427c-ac3d-b82c1582f7f9?hideAccepted=false
```

```json
{
   "sessionId":"f67fea0a-90d4-427c-ac3d-b82c1582f7f9",
   "operationDay": "2017-05-03",
   "cashlessRecords":[

   ],
   "payInRecords":[

   ],
   "payOutsRecords":[
      {
         "info":{
            "id":"e08a16b6-931c-4068-9aa5-b740d5ce726b",
            "date":"2017-05-03T00:00:00",
            "creationDate":"2017-05-03T14:08:56.027",
            "group":"PAYOUT",
            "accountId":"ad3cc1aa-a60e-c85c-e66d-3904490de4b9",
            "counteragentId":"2c6f7e76-2fee-473e-879e-4c4c2faaa032",
            "paymentTypeId":null,
            "type":"PAYCOL",
            "sum":2660,
            "comment":"Закрытие кассовой смены №1",
            "auth":{
               "user":"2c6f7e76-2fee-473e-879e-4c4c2faaa032",
               "card":"8888"
            },
            "causeEventId":"4fc18ec8-8442-4128-858f-0896550d09a8",
            "cashierId":"2c6f7e76-2fee-473e-879e-4c4c2faaa032",
            "departmentId":"cb90393a-8299-4af1-9fab-5ec308726266",
            "cashFlowCategory":{
               "id":"14c0fe4b-76ec-2681-846e-81d1ec32db08",
               "code":"1",
               "parentCategoryId":null,
               "type":"OPERATIONAL"
            }
         },
         "actualSum":2660,
         "originalSum":2660,
         "editedPayAccountId":"ad3cc1aa-a60e-c85c-e66d-3904490de4b9",
         "originalPayAccountId":"ad3cc1aa-a60e-c85c-e66d-3904490de4b9",
         "payAgentId":"ad3cc1aa-a60e-c85c-e66d-3904490de4b9",
         "paymentTypeId":null,
         "editableComment":"test",
         "status":"ACCEPTED"
      }
   ]
}
```

- `info.group`: `CARD`, `CREDIT`, `PAYOUT`, `PAYIN`.
- `info.date`: «Проводки оплат заказов содержат в этом поле учетный день, округленный до суток.»
- Table vs example: `payOutRecords` / `payOutsRecords`, `causeEvenId` / `causeEventId`, `parentCategory` / `parentCategoryId`. `operationDay` and record `status` appear **only in the example**. `operationDay` is the only place in these endpoints that shows the shift's accounting day.

Also on the page, not needed for reading sales: `GET …/cashshifts/closedSessionDocument/{id}` («Возвращает существующий документ, либо создает новый») and `POST …/cashshifts/save`.

### Older journal: `GET /resto/api/events/sessions` [DOC], since 5.0 (H/sobytiya)

`from_time`, `to_time` as `yyyy-MM-ddTHH:mm:ss.SSS`, `to_time` exclusive. Returns «Время открытия, время закрытия, менеджер, номер смены, номер кассы, опер. день.» No body example. The events API needs licence module 2200 and right `B_VTJ`.

## 3. OLAP v2, SALES

Sources: H/olap-otchety-v2, H/formirovanie-olap-otcheta-v-api, H/primery-vyzova-olap-otchet-v2 (all updated 11/30/2026).

### Request: `POST /resto/api/v2/reports/olap` [DOC+EX]

`Content-type: Application/json; charset=utf-8`

| Key | Required | Quote / rule |
|---|---|---|
| `reportType` | not stated | `SALES` / `TRANSACTIONS` / `DELIVERIES` |
| `buildSummary` | no | since 5.3.4; «до версии 9.1.2 по умолчанию true, с версии 9.1.2 по умолчанию false». Template shows it as the string `"true"`, a saved preset as `null` |
| `groupByRowFields` | not stated | fields with `groupingAllowed = true` |
| `groupByColFields` | no | same rule |
| `aggregateFields` | not stated | page says `filteringAllowed = true`; in the `columns` table the flag for this is `aggregationAllowed` |
| `filters` | date filter required | an **object keyed by field name** |

Naming of the totals switch: v2 body `buildSummary`; v1 query and `byPresetId` query `summary`; the limits page writes `build-summary=false`.

**No documented example groups by shift *and* receipt.** The nearest real one groups by shift, open and close time, and dish. Verbatim:

```json
{
    "reportType": "SALES",
    "groupByRowFields": [
            "OpenDate.Typed",
            "SessionNum",
            "OpenTime",
            "CloseTime",
            "DishName",
            "OrderType",
            "Delivery.CustomerName",
            "Delivery.CustomerPhone",
            "PayTypes"
    ],
    "groupByColFields": [],
    "aggregateFields": [
        "DishSumInt"
    ],
    "filters": {
        "OpenDate.Typed": {
            "filterType": "DateRange",
            "periodType": "CUSTOM",
            "from": "2025-03-01T00:00:00.000",
            "to": "2025-03-31T00:00:00.000"
            
        },
        "DeletedWithWriteoff": {
            "filterType": "IncludeValues",
            "values": [
                "NOT_DELETED"
            ]
        },
        "OrderDeleted": {
            "filterType": "IncludeValues",
            "values": [
                "NOT_DELETED"
            ]
        }
    }
}
```

Response to it, verbatim rows 1, 3, 5, 9, 10, 11 of 11 (omitted rows have the same shape):

```json
{
    "data": [
        {
            "CloseTime": "2025-03-18T12:05:24.618",
            "Delivery.CustomerName": "Гость Первый",
            "Delivery.CustomerPhone": "+70000000001",
            "DishName": "Лимонад",
            "DishSumInt": 176,
            "OpenDate.Typed": "2025-03-18",
            "OpenTime": "2025-03-18T11:36:48",
            "OrderType": null,
            "PayTypes": "Наличные",
            "SessionNum": 17
        },
        {
            "CloseTime": "2025-03-18T19:11:06.321",
            "Delivery.CustomerName": null,
            "Delivery.CustomerPhone": null,
            "DishName": "Пицца ",
            "DishSumInt": 240,
            "OpenDate.Typed": "2025-03-18",
            "OpenTime": "2025-03-18T19:10:47",
            "OrderType": "Доставка самовывоз",
            "PayTypes": "Банковские карты",
            "SessionNum": 17
        },
        {
            "CloseTime": "2025-03-18T19:19:12.99",
            "Delivery.CustomerName": "Гость Второй",
            "Delivery.CustomerPhone": "+70000000002",
            "DishName": "Пицца ",
            "DishSumInt": 240,
            "OpenDate.Typed": "2025-03-18",
            "OpenTime": "2025-03-18T19:18:35",
            "OrderType": "Доставка самовывоз",
            "PayTypes": "Банковские карты",
            "SessionNum": 17
        },
        {
            "CloseTime": "2025-03-19T12:58:35.344",
            "Delivery.CustomerName": "Гость Второй",
            "Delivery.CustomerPhone": "+70000000002",
            "DishName": "Пицца ",
            "DishSumInt": 240,
            "OpenDate.Typed": "2025-03-18",
            "OpenTime": "2025-03-19T12:56:35",
            "OrderType": "Доставка самовывоз",
            "PayTypes": "Банковские карты",
            "SessionNum": 17
        },
        {
            "CloseTime": "2025-03-24T10:26:53.437",
            "Delivery.CustomerName": null,
            "Delivery.CustomerPhone": null,
            "DishName": "Шоколадный батончик MARS",
            "DishSumInt": 50,
            "OpenDate.Typed": "2025-03-18",
            "OpenTime": "2025-03-24T10:23:59",
            "OrderType": null,
            "PayTypes": "Наличные",
            "SessionNum": 17
        },
        {
            "CloseTime": "2025-03-25T12:44:08.425",
            "Delivery.CustomerName": null,
            "Delivery.CustomerPhone": null,
            "DishName": "Пицца ",
            "DishSumInt": 240,
            "OpenDate.Typed": "2025-03-24",
            "OpenTime": "2025-03-24T13:21:53",
            "OrderType": "Доставка самовывоз",
            "PayTypes": "Наличные",
            "SessionNum": 18
        }
    ],
    "summary": []
}
```

The names and phones are invented here, everything else in the sample is as on the page of iiko.

What it shows:

- Two rows of shift 17 have `OpenDate.Typed` 2025-03-18 while the order opened on 2025-03-19 and 2025-03-24: in this sample the accounting day follows the shift, not the clock. This is read off the rows, not stated as a rule.
- Rows are flat. Keys are alphabetical, not in request order. Group and aggregate fields sit together.

**Constructed, not from the docs** — a body grouped by shift and receipt, without the two "deleted" filters, using only field names listed in H/olap-otchety-v1 with the right flags (7 fields, the recommended maximum):

```json
{
    "reportType": "SALES",
    "buildSummary": false,
    "groupByRowFields": ["OpenDate.Typed", "SessionNum", "OrderNum", "DishCode", "DishName"],
    "groupByColFields": [],
    "aggregateFields": ["DishAmountInt", "DishDiscountSumInt"],
    "filters": {
        "OpenDate.Typed": {
            "filterType": "DateRange",
            "periodType": "CUSTOM",
            "from": "2025-03-18T00:00:00.000",
            "to": "2025-03-19T00:00:00.000"
        }
    }
}
```

### Filters [DOC+EX] (H/olap-otchety-v2)

```json
"DeletedWithWriteoff": {
"filterType": "ExcludeValues",
"values": ["DELETED_WITH_WRITEOFF","DELETED_WITHOUT_WRITEOFF"]
},
"OrderDeleted": {
"filterType": "IncludeValues",
"values": ["NOT_DELETED"]
}
```

```json
"SessionNum": {
"filterType": "Range",
"from": 758,
"to": 760,
"includeHigh": true
}
```

```json
"OpenDate.Typed": {
"filterType": "DateRange",
"periodType": "CUSTOM",
"from": "2014-01-01T00:00:00.000",
"to": "2014-01-03T00:00:00.000"
}
```

- `IncludeValues` / `ExcludeValues`: for ENUM and STRING. `Range`: INTEGER, PERCENT, AMOUNT, MONEY. `DateRange`: DATETIME, DATE.
- `includeLow` default **true**, `includeHigh` default **false**: `to` is exclusive by default, for `Range` as well.
- `includeHigh: true` «имеет смысл только у полей, выдающих округленную ДАТУ, а не ДАТУ-ВРЕМЯ».
- Date format: «yyyy-MM-dd'T'HH:mm:ss.SSS»; another example on the page passes plain `"2018-09-04"` with both bounds included.
- `periodType`: `CUSTOM`, `OPEN_PERIOD`, `TODAY`, `YESTERDAY`, `CURRENT_WEEK`, `CURRENT_MONTH`, `CURRENT_YEAR`, `LAST_WEEK`, `LAST_MONTH`, `LAST_YEAR`. For all but `CUSTOM` the bounds are ignored, but `from` «обязательна, его значение может быть любым».
- **Required filter:** «Начиная с 5.5, каждый OLAP-запрос должен содержать фильтр по дате». For SALES the field is `OpenDate.Typed` (4.1: `OpenDate`).
- Time-of-day filter: add `OpenTime` as a second `DateRange`.
- Deleted rows: every sales example filters them out explicitly. 3RD (Cloud): without the two filters deleted dishes and orders are included. Not stated for iikoServer.

### Response [DOC+EX]

`{"data": [ {row}, … ], "summary": [ [ {group keys}, {aggregates} ], … ]}`

- `summary` is an array of **pairs**; an empty first object = grand total. Order of the pairs is arbitrary in the examples. With totals off: «"summary": [ ]  будет пустой».
- Column grouping (`groupByColFields`) does not nest: the column field is one more key in the row.

Verbatim, showing a null group value (H/primery-vyzova-olap-otchet-v2, «Выручка по категориям блюд»; its request groups by `DishCategory`):

```json
{
  "data": [
    {
      "DishCategory": null,
      "DishDiscountSumInt": 8967.73,
      "DishSumInt": 9900,
      "GuestNum": 88,
      "UniqOrderId": 93
    },
    {
      "DishCategory": "Без скидки",
      "DishDiscountSumInt": 80296.57,
      "DishSumInt": 84800,
      "GuestNum": 86,
      "UniqOrderId": 87
    },
    {
      "DishCategory": "Со скидкой",
      "DishDiscountSumInt": 376575.2,
      "DishSumInt": 396335,
      "GuestNum": 425,
      "UniqOrderId": 449
    }
  ],
  "summary": [
    [
      {
        
      },
      {
        "DishDiscountSumInt": 465839.5,
        "DishSumInt": 491035,
        "GuestNum": 457,
        "UniqOrderId": 482
      }
    ],
    [
      {
        "DishCategory": "Без скидки"
      },
      {
        "DishDiscountSumInt": 80296.57,
        "DishSumInt": 84800,
        "GuestNum": 86,
        "UniqOrderId": 87
      }
    ],
    [
      {
        "DishCategory": "Со скидкой"
      },
      {
        "DishDiscountSumInt": 376575.2,
        "DishSumInt": 396335,
        "GuestNum": 425,
        "UniqOrderId": 449
      }
    ],
    [
      {
        "DishCategory": null
      },
      {
        "DishDiscountSumInt": 8967.73,
        "DishSumInt": 9900,
        "GuestNum": 88,
        "UniqOrderId": 93
      }
    ]
  ]
}
```

### Serialization

| What | How | Mark |
|---|---|---|
| Money, amounts, counts | JSON numbers, not strings, no padding: `0`, `50`, `179786.5`, `8967.73` | [DOC+EX] (the abstract template shows quoted strings, the real examples do not) |
| `DATE` (`OpenDate.Typed`) | `"2025-03-18"` from `POST …/olap`; `"2025-03-18T00:00:00"` for the same rows from `GET …/olap/byPresetId/{id}` | [DOC+EX], both on H/formirovanie-olap-otcheta-v-api |
| `OpenDate` (old, STRING) | `"2014.01.01"` | [DOC+EX] |
| `DATETIME` | `"2025-03-18T12:05:24.618"`, `"…19:19:12.99"`, `"…11:36:48"`: no offset, trailing zeros and empty fraction cut | [DOC+EX] |
| `HourClose` (STRING) | `"16"` | [DOC+EX] |
| `SessionNum` (INTEGER) | `17` | [DOC+EX] |
| Empty STRING group value | key present, value `null`: `"OrderType": null`, `"DishCategory": null`, `"Delivery.CustomerName": null`. No absent key and no `""` in any example | [DOC+EX] |
| No payment type | text `"(без оплаты)"`, not null | [DOC+EX] |
| **Empty `OrderNum`** | Unknown: null, 0 or absent; also unknown whether it can be empty at all. All documented nulls are STRING fields; no example outputs `OrderNum` | [NOT DOC]. Closest: `null` with the key present |
| ENUM in rows (`Storned`, `OrderDeleted`, …) | No example has an ENUM in `data`. Filters use codes such as `"NOT_DELETED"` | [NOT DOC] |
| Percent | «Процент (от 0 до 1)» | [DOC] |
| No rows at all | presumably `"data": []` | [NOT DOC] |
| Row order | Examples look sorted by the group fields; not promised | [NOT DOC] |

### `GET /resto/api/v2/reports/olap/columns?reportType=SALES` [DOC+EX, 3 fields shown], since 4.1

An **object keyed by field name**. «Устаревшие поля (deprecated) не выводятся.» Verbatim:

```json
{
  "PercentOfSummary.ByCol": {
    "name": "% по столбцу",
    "type": "PERCENT",
    "aggregationAllowed": true,
    "groupingAllowed": false,
    "filteringAllowed": false,
    "tags": [
      "Оплата"
    ]
  },
  "PercentOfSummary.ByRow": {
    "name": "% по строке",
    "type": "PERCENT",
    "aggregationAllowed": true,
    "groupingAllowed": false,
    "filteringAllowed": false,
    "tags": [
      "Оплата"
    ]
  },
  "Delivery.Email": {
    "name": "e-mail доставки",
    "type": "STRING",
    "aggregationAllowed": false,
    "groupingAllowed": true,
    "filteringAllowed": true,
    "tags": [
      "Доставка",
      "Клиент доставки"
    ]
  }
}
```

Documented types: `ENUM`, `STRING`, `ID`, `DATETIME`, `INTEGER`, `PERCENT`, `DURATION_IN_SECONDS`, `AMOUNT`, `MONEY` (`DATE` is used elsewhere on the page). 3RD: the recorded answer also has `ID_STRING` and `OBJECT`.

### Field names

Names, types and flags (A aggregate, G group, F filter) from H/olap-otchety-v1, the only official field list; v2 refers to `columns`. Meanings from https://ru.iiko.help/articles/iikooffice-9-x/olap-sales

| Need | Field | Type, flags | Meaning (quote) |
|---|---|---|---|
| Receipt number | `OrderNum` | INTEGER AGF | «Номер чека внутри кассовой смены» |
| Receipt count | `UniqOrderId` | INTEGER A | «Общее количество чеков, пробитых за период, включая сторнированные» |
| Order count | `UniqOrderId.OrdersCount` | AMOUNT A | «Количество заказов за период, исключая отмененные» |
| Shift number | `SessionNum` | INTEGER GF | «Номер кассовой смены, во время которой зафиксирована продажа» |
| Accounting day | `OpenDate.Typed` | DATE GF | «Дата, на которую зафиксирован факт продажи… может не совпадать с фактической датой продажи» |
| Open / close time | `OpenTime`, `CloseTime` | DATETIME GF | order times |
| Dish name | `DishName` | STRING GF | «Название проданного блюда» |
| Dish code | `DishCode` | STRING GF | «Номенклатурный код блюда – артикул» |
| Dish id | [NOT DOC] | | 3RD: `DishId`, ID_STRING GF |
| Quantity | `DishAmountInt` | AMOUNT AGF | «Количество позиций в заказе, банкете или доставке» |
| Sum with discount | `DishDiscountSumInt` | MONEY A | «Сумма без скидки - Сумма скидки» |
| Sum without discount | `DishSumInt` | MONEY A | «Стоимость блюда без учета скидки или надбавки» |
| Discount | `DiscountSum` | MONEY AF (3RD: A only) | «Если блюдо удалено, то сумма скидки равна нулю» |
| Discount type | `OrderDiscount.Type` | STRING GF | several names in one string |
| Waiter of the order | `OrderWaiter.Name` | STRING GF | «Сотрудник, который создал заказ» |
| Waiter of the dish | `WaiterName` | STRING GF | «сотрудник, который добавил блюдо в заказ» |
| Order type | `OrderType` | STRING GF | Defaults: «Обычный заказ», «Доставка курьером», «Доставка самовывоз». `null` in the example |
| Legal entity | `JurName` | STRING GF | «Название юридического лица» |
| Cash register | `CashRegisterName` | STRING GF | «Наименование главной кассы группы» |
| Register number / serial | [NOT DOC] as names («Номер кассы», «Серийный номер ФР») | | 3RD: `CashRegisterName.Number` INTEGER, `CashRegisterName.CashRegisterSerialNumber` STRING |
| Receipt returned | `Storned` | ENUM GF, `TRUE`/`FALSE` | «был ли оформлен возврат чека. Используйте поле для фильтрации сторнированных заказов» |
| Return sum | `DishReturnSum` | MONEY AGF | «Сумма с учетом скидок и надбавок, которую получил гость при возврате чека» |
| Operation | `OperationType` | ENUM GF | `STORNED`, `PREPAY`, `PREPAY_RETURN`, `NO_PAYMENT`, `PAYMENT` |
| Dish deleted | `DeletedWithWriteoff` | ENUM GF | `NOT_DELETED`, `DELETED_WITHOUT_WRITEOFF`, `DELETED_WITH_WRITEOFF` |
| Order deleted | `OrderDeleted` | ENUM GF | `NOT_DELETED`, `DELETED` |
| Dish or modifier | `DishType` | ENUM GF | `DISH`, `GOOD`, `MODIFIER` |
| Payment type | `PayTypes` | STRING GF | «Способ, которым оплачен заказ» |
| Fiscal receipt numbers | [NOT DOC] as a name («Номера фиск. чеков») | | 3RD: `FiscalChequeNumber`, STRING. Absent when the receipt was not fiscal |
| Order / line / shift id | [NOT DOC] | | 3RD: `UniqOrderId.Id`, `ItemSaleEvent.Id`, `SessionID` (all type ID, GF); `SourceOrderNum`, `SourceOrderId` |

Enum codes: H/kody-bazovykh-tipov. **How a return looks in rows** (negative quantity, a second row, or the same row with `Storned`; which shift it lands in) is [NOT DOC].

### v1 vs v2

| | v1 `GET /resto/api/reports/olap` (H/olap-otchety-v1) | v2 `POST /resto/api/v2/reports/olap` |
|---|---|---|
| Parameters | query: `report`, `groupRow`, `groupCol`, `agr` (repeatable), `from`, `to`, `summary` | JSON body |
| Dates | `DD.MM.YYYY`, no field choice | ISO, in `filters` |
| Filters | only the period | any field with `filteringAllowed` |
| Report types | also `STOCK` | SALES, TRANSACTIONS, DELIVERIES |
| Response | «Структура report», **no example** [NOT DOC]; H/printsipy-raboty says entities are XML | JSON, above |
| Totals default | true, false since 9.1.2 | same |

v1 example request:

```
https://localhost:8080/resto/api/reports/olap?key=ec621550-afae-133e-80c8-76155db2b268&report=SALES&from=01.12.2014&to=18.12.2014&groupRow=WaiterName&groupRow=OpenTime&agr=fullSum&agr=OrderNum
```

### Saved reports [DOC+EX] (H/prednastroennye-olap-otchety-vv2)

`GET …/v2/reports/olap/presets`, `…/presets/{presetType}` (`stock`, `sales`, `transactions`, `deliveries`), `…/byPresetId/{presetId}?dateFrom=&dateTo=&summary=` (`dateTo` exclusive).

## 4. Errors

Source: H/opisanie-oshibok. «Любой метод серверного REST API v1 и REST API v2 вместо ответа в задокументированном формате может вернуть одну из следующих ошибок с телом text/plain». **Plain text, not JSON, even for v2.** [DOC, message texts given]

| Code | Meaning | Texts quoted on the page |
|---|---|---|
| 400 | bad request, or an internal error from incomplete data | `Wrong date format: 2019-0513 15:26` · `Malformed Product id: ''` · `Argument for @NotNull parameter 'arg' of … must not be null` |
| 401 | no `key`, token expired, server restarted or restarting | `Token is expired or invalid`, `API access token expired` (H/avtorizatsiya) |
| 403 | no licence, no free connection, no right | `Module %s is blocked within current license` · `License enhancement is required: no connections available for module %s` · `Permission denied` |
| 404 | «Объект не найден, некорректный путь» | — |
| 409 | business error, show it to the user | `Доступ запрещен КОД_ПРАВА` · `У вас нет права изменять документы задним числом.` |
| 500 | internal error | `java.net.SocketException: Connection reset` · `product == null` |

- Texts are not localized, except 409, may contain line breaks and are not escaped. H/avtorizatsiya disagrees: «язык сообщения зависит от настроек сервера», and its 401 texts are in Russian.
- An **HTML** body (`text/html`, `text/xhtml`) means a network or server setup error, «реже о рестарте сервера».
- On 401: «истек таймаут сессии (обычно 1 час) с момента входа или момента последнего запроса, если работает "обновление токена" (не реализовано в REST API v1/v2)», which agrees with §1.

| Case asked about | iikoServer | Closest |
|---|---|---|
| Two requests at once | [NOT DOC]: only the rule to send them one by one (§5). No code, no text, not said whether the server queues or refuses | A 500 text exists, `Operation is not allowed in %s's thread`; nothing links it to this case |
| Too long period | [NOT DOC]: only a recommendation, no limit in the request docs | 3RD Cloud: 400, `CUSTOM` over 31 days |
| Unknown field | [NOT DOC] | General 400. 3RD Cloud: 400 «про неизвестное поле», «ошибку с именем проблемного поля» |
| No date filter | rule documented, answer [NOT DOC] | 3RD Cloud: 400 |
| Slow report / timeout | [NOT DOC] | For large chains, totals switched on «может привести к зависанию сервера» |

Cloud errors are JSON `{"message": …, "details": …}`, a different shape: https://api.iiko.help/docs/guides/olap-reports/ and https://api-ru.iiko.services/docs

## 5. Limits and advice that change polling

Source: H/ogranicheniya-i-rekomendatsii, a list of five points. [DOC]

1. «Запросы должны выполнятся последовательно друг за другом. Каждый следующий запрос должен быть отправлен только после того, как выполнился предыдущий запрос.»
2. «Запрашивайте данные за период не длиннее одного месяца, в идеале — за один день или неделю.»
3. «…указывайте в запросе значение параметра build-summary=false. Для крупных сетей значение build-summary=true может привести к зависанию сервера.»
4. «При построении OLAP-отчета рекомендуется использовать не более 7 полей.» Whether filters count is not said; iiko's own example in §3 uses 9 group fields + 1 aggregate.
5. Try queries on a demo server first.

Not documented: requests per minute, polling interval, timeout, maximum answer size, paging.

**Open shift:**
- The shift list can be filtered by `OPEN`. [DOC]
- iikoOffice builds the OLAP sales report on the current shift and it already contains sold dishes: «формируется отчет по текущей кассовой смене… блюда «Щи» уже были проданы, поэтому они в списке есть». Source: https://ru.iiko.help/articles/iikooffice-9-x/topic-3020 [DOC for the office program; for the API NOT DOC]
- Delay between till and server: [NOT DOC]. 3RD: iikoWeb docs say the same request for today «will produce a different result after each cashing out transaction»; Renta reloads the last 3 days by default because figures «keep moving while shifts are closed and orders are corrected».
- OLAP has no revision parameter; `cashshifts/list` has `revisionFrom`, but its answer returns no revision.

**News** (H/api-novosti, updated 11/30/2026): nothing about iikoServer OLAP, shifts or the login change; the 2027-01-30 date is only on H/avtorizatsiya.

## 6. Sources outside ru.iiko.help (all 3RD)

- iikoCloud OLAP guide: https://api.iiko.help/docs/guides/olap-reports/ ; spec: https://api-ru.iiko.services/api-docs/docs
- iikoWeb Public API: https://documenter.getpostman.com/view/2896430/TVemBpmn (uses `UniqOrderId.Id` + `OpenDate.Typed` + `Storned` to open one receipt)
- Renta field list: https://renta.im/docs/sources/iikoweb/ (`UniqOrderId.Id`, `DishId`, `CashRegisterName.Number`)
- Recorded `columns` answer: link in §0. The author's repo describes a client of `/resto/api`; when and on which server version it was recorded is unknown.
- Client that groups by `UniqOrderId.Id` and `DishId` via `/resto/api/v2/reports/olap`: https://github.com/Temirlan200270/RestoMind/blob/HEAD/app/integrations/iiko_server_client.py
