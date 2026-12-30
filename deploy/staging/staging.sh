#!/usr/bin/env bash
# Script: the only command of staging on the server: brings up new versions, goes back from bad ones, resets the data.
#
# Created: 2026-12-30
# Status: active
#
# Purpose: keeps the stand with training data at the version that the tag "staging" of the image names.
# Context: GitHub moves the tag after a merge into main and has no key of the server, the server has no key of GitHub. So a
#   timer calls "staging.sh update" once a minute, and the server asks by itself.
# Why this exists: a migration cannot be undone. Somebody has to copy the database before it, to look whether the new version
#   really works, and to put everything back if it does not. Compose alone does none of this.
# When to use: on the server, by the timer or by hand. The commands are listed in usage() below.
# When not to use: for real data. The stand has no backups, and "reset" throws everything away.
# Inputs: staging.env (settings and passwords, only for its owner), the registry of images.
# Outputs: lines with a time for the journal. Exit code 0 all right, 1 something is wrong, 2 wrong usage.
# Side effects: containers, networks and one volume of the Compose project STAGING_PROJECT, images of the repository in
#   STAGING_IMAGE, and in its folder: state, releases/, this file itself. Nothing else on the machine is touched.
# Safety: secrets go only through variables of the environment, never through arguments, and are cut out of every printed line.
#   Images are removed one by one, only those of our repository.
# Idempotency and resume: it may be killed at any moment. The file "state" says what was going on, and the next call finishes
#   it. Two calls never work at the same time.
# Environment: RMS_STAGING_HOME, the folder to work in. Without it the folder of this file.
# Needs: Linux, bash 4.4, Docker with Compose, coreutils, flock, curl.
#
# Usage:
#   ./staging.sh update
#   ./staging.sh status
#
# Related: docs/staging.md, compose.yaml and Caddyfile next to it, .github/workflows/staging.yml
# Removal: together with the stand, see docs/staging.md.

# Without -e on purpose: it is silent about where it stops, and inside of a condition it does not work at all. Every step that
# may fail is checked.
set -uo pipefail
# Letters in patterns are only those of ASCII.
export LC_ALL=C
umask 077
# What the shell of a person says about other projects has nothing to do with this one.
unset "${!COMPOSE_@}"

readonly REGISTRY_SECONDS=15       # one question to the registry, and there are three at most
readonly PULL_SECONDS=1200         # a slow line, but not a dead one
readonly DOCKER_SECONDS=120        # one short command of Docker
readonly DATABASE_START_SECONDS=180
readonly SQL_SECONDS=900           # a copy of the database
readonly MIGRATION_SECONDS=900
readonly LOCK_SECONDS=1
readonly RESTARTS_OF_BROKEN=3      # a program that has started so often in vain will not start at all
readonly LOG_LINES=30
readonly REASON_BYTES=300
readonly KB_IN_GB=1048576

# Where the image keeps the files of a version. Another path would be unknown to the script that already works on the server.
readonly FILES_IN_IMAGE=/rms/deploy/staging
readonly PROJECT_LABEL=com.docker.compose.project
readonly SERVICE_LABEL=com.docker.compose.service
readonly FILES_LABEL=rms.staging.files
readonly DATABASE_VOLUME=database-data

readonly MANIFESTS='application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json'

# --- What is printed ---------------------------------------------------------------------------------------------------------

# Filled by read_settings.
SECRETS=()

# Puts the text without any secret into MASKED.
mask() {
  local secret
  MASKED=$1
  for secret in "${SECRETS[@]}"; do MASKED=${MASKED//"$secret"/***}; done
}

say() {
  mask "$*"
  printf '%(%Y-%m-%d %H:%M:%S)T %s\n' -1 "$MASKED"
}

# For answers that the journal of the timer does not need every minute.
say_to_person() {
  if [[ -t 1 ]]; then say "$@"; fi
}

die() {
  say "Ошибка: $*"
  exit 1
}

usage() {
  cat >&2 <<'TEXT'
Как пользоваться: staging.sh КОМАНДА
  update          поставить новую версию, если она появилась; эту команду каждую минуту вызывает таймер
  update --again  то же, но попробовать и ту версию, которая уже не запустилась
  reset           удалить все данные стенда и создать учебные заново
  status          какая версия работает и всё ли в порядке
  stop            остановить стенд, таймер его не запустит
  start           запустить остановленный стенд
TEXT
}

say_lines() {
  local line
  while IFS= read -r line; do
    line=${line//$'\r'/}
    if [[ -n ${line//[[:space:]]/} ]]; then say "  | $line"; fi
  done
}

# Runs a command and prints what it says, line by line and with the time. It stays in OUTPUT.
run() {
  local status
  OUTPUT=$("$@" 2>&1)
  status=$?
  # Through a pipe: a here-string may need a file, and the disk may be full.
  printf '%s\n' "$OUTPUT" | say_lines
  return "$status"
}

# Why the last command of run() has failed: one line. Our own programs begin it with "Ошибка:", others say it at the end.
reason_of_output() {
  local line last=''
  while IFS= read -r line; do
    line=${line//$'\r'/}
    [[ -n ${line//[[:space:]]/} ]] || continue
    last=$line
    if [[ $line == *Ошибка:* ]]; then break; fi
  done < <(printf '%s\n' "$OUTPUT")
  REASON="$1: ${last:-причина неизвестна}"
}

# --- Settings ----------------------------------------------------------------------------------------------------------------

declare -A SETTINGS=(
  [STAGING_IMAGE]=ghcr.io/alcovegan/rms-df:staging
  [STAGING_PORT]=18700
  [STAGING_PROJECT]=rms-staging
  [STAGING_LOGIN]=rms
  [STAGING_PASSWORD_HASH]=''
  [DATABASE_OWNER_PASSWORD]=''
  [DATABASE_APP_PASSWORD]=''
  [STAGING_MIN_FREE_GB]=8
  [STAGING_START_SECONDS]=180
)

# The file is read and not executed. A value may stand in quotes, and nothing in it has a special meaning.
read_settings_file() {
  local file=$1 mode line name value number=0
  [[ -f $file && -r $file ]] || die "нет файла $file. Как его заполнить, написано в docs/staging.md"
  mode=$(stat -L -c %a -- "$file") || die "не удалось узнать, кому доступен файл $file"
  [[ $mode == *00 ]] || die "файл $file с паролями могут прочитать другие. Выполните: chmod 600 $file"
  while IFS= read -r line || [[ -n $line ]]; do
    number=$((number + 1))
    line=${line%$'\r'}
    [[ $line =~ ^[[:space:]]*(#.*)?$ ]] && continue
    [[ $line =~ ^[[:space:]]*([A-Z][A-Z0-9_]*)=(.*)$ ]] || die "строка $number в $file непонятна, нужно ИМЯ=значение"
    name=${BASH_REMATCH[1]}
    value=${BASH_REMATCH[2]}
    # A setting that this version does not know may be for the next one, so it is passed on. But only a setting.
    [[ $name =~ ^(STAGING|DATABASE|TILL|TRAINING_TILL|RMS)_ ]] || die "в $file неизвестная настройка $name"
    if [[ $value =~ ^\'(.*)\'[[:space:]]*$ || $value =~ ^\"(.*)\"[[:space:]]*$ ]]; then
      value=${BASH_REMATCH[1]}
    else
      value=${value%"${value##*[![:space:]]}"}
    fi
    # As in .env: empty means the default.
    if [[ -n $value ]]; then SETTINGS[$name]=$value; fi
  done < "$file"
}

require_setting() {
  local name=$1 pattern=$2 meaning=$3
  [[ -n ${SETTINGS[$name]} ]] || die "в staging.env нет $name: $meaning"
  # Only the name: the value may be a password with a mistake in it.
  [[ ${SETTINGS[$name]} =~ $pattern ]] || die "неверное значение $name в staging.env: $meaning"
}

require_number() {
  local name=$1 most=$2
  require_setting "$name" '^[0-9]{1,9}$' "нужно целое число от 1 до $most"
  local number=$((10#${SETTINGS[$name]}))
  ((number >= 1 && number <= most)) || die "неверное значение $name в staging.env: нужно целое число от 1 до $most"
  SETTINGS[$name]=$number
}

# For a part of an address: a password may have any sign in it.
encode() {
  local text=$1 sign index
  ENCODED=''
  for ((index = 0; index < ${#text}; index++)); do
    sign=${text:index:1}
    case $sign in
      [A-Za-z0-9._~-]) ENCODED+=$sign ;;
      *)
        printf -v sign '%%%02X' "'$sign"
        ENCODED+=$sign
        ;;
    esac
  done
}

read_settings() {
  local name
  read_settings_file "$HOME_DIR/staging.env"
  require_setting STAGING_IMAGE '^[a-z0-9.-]+(:[0-9]+)?(/[a-z0-9._-]+)+:[A-Za-z0-9_][A-Za-z0-9._-]*$' 'нужен адрес образа с реестром и меткой'
  require_number STAGING_PORT 65535
  require_setting STAGING_PROJECT '^[a-z0-9][a-z0-9_-]*$' 'можно маленькие латинские буквы, цифры, дефис и подчёркивание'
  require_setting STAGING_LOGIN '^[A-Za-z0-9._-]+$' 'можно латинские буквы, цифры, точку, дефис и подчёркивание'
  require_setting STAGING_PASSWORD_HASH '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$' 'нужен хеш bcrypt, в одинарных кавычках'
  require_setting DATABASE_OWNER_PASSWORD '^[ -~]+$' 'нужны латинские буквы, цифры и знаки'
  require_setting DATABASE_APP_PASSWORD '^[!-~]+$' 'нужны латинские буквы, цифры и знаки без пробелов'
  require_number STAGING_MIN_FREE_GB 1000000
  require_number STAGING_START_SECONDS 3600

  PROJECT=${SETTINGS[STAGING_PROJECT]}
  REPOSITORY=${SETTINGS[STAGING_IMAGE]%:*}
  SERVER_ROLE=rms_app
  for name in DATABASE_OWNER_PASSWORD DATABASE_APP_PASSWORD STAGING_PASSWORD_HASH; do
    encode "${SETTINGS[$name]}"
    SECRETS+=("${SETTINGS[$name]}" "$ENCODED")
  done
  encode "${SETTINGS[DATABASE_APP_PASSWORD]}"
  SERVER_DATABASE_URL="postgres://$SERVER_ROLE:$ENCODED@database:5432/rms"
  readonly PROJECT REPOSITORY SERVER_ROLE SERVER_DATABASE_URL SETTINGS SECRETS
}

# --- State -------------------------------------------------------------------------------------------------------------------

# TASK is what has been begun and not finished:
#   installing  the first version comes up, there was no database before it
#   copying     the programs are stopped, the database is being copied, the new version has not touched it yet
#   changing    the copy is complete, the new version may have changed the database
#   finishing   the new version has won, the copy and old files are not removed yet
#   start       the current version has to come up with the data that are there
#   reset       the data have to be made anew
readonly STATE_FIELDS=(
  CURRENT_VERSION CURRENT_DIGEST CURRENT_SINCE PREVIOUS_VERSION PREVIOUS_DIGEST
  FAILED_VERSION FAILED_DIGEST FAILED_AT FAILED_REASON
  STOPPED TASK NEXT_VERSION NEXT_DIGEST
)
readonly STATE_END='END=yes'

load_state() {
  local name line is_whole=''
  for name in "${STATE_FIELDS[@]}"; do printf -v "$name" '%s' ''; done
  [[ -e $STATE_FILE ]] || return 0
  while IFS= read -r line; do
    if [[ $line == "$STATE_END" ]]; then is_whole=yes; fi
    for name in "${STATE_FIELDS[@]}"; do
      if [[ $line == "$name="* ]]; then printf -v "$name" '%s' "${line#*=}"; fi
    done
  done < "$STATE_FILE"
  # Without it nobody knows whose database that is, and guessing could cost the data.
  [[ $is_whole == yes ]] || die "файл $STATE_FILE повреждён. Что делать, написано в docs/staging.md"
}

# Whole or not at all, also if the power fails right now. Fails on a full disk and leaves the file as it was.
save_state() {
  local name
  if (
    for name in "${STATE_FIELDS[@]}"; do printf '%s=%s\n' "$name" "${!name}" || exit 1; done
    printf '%s\n' "$STATE_END"
  ) 2> /dev/null > "$STATE_FILE.new" && sync "$STATE_FILE.new" && mv -f "$STATE_FILE.new" "$STATE_FILE"; then
    # The new state counts from here on, so this is no failure any more: whoever goes by it would go the other way.
    sync "$HOME_DIR" || say "Не удалось дописать папку $HOME_DIR на диск."
    return 0
  fi
  say "Не удалось записать $STATE_FILE. Есть ли место на диске?"
  return 1
}

now() {
  printf '%(%Y-%m-%d %H:%M)T' -1
}

# --- Docker ------------------------------------------------------------------------------------------------------------------

# In the foreground: otherwise Ctrl+C would not reach the command.
limited() {
  timeout --foreground --kill-after=10 "$@"
}

dock() {
  limited "$DOCKER_SECONDS" docker "$@"
}

# compose VERSION DIGEST SECONDS ARGUMENTS...: every version runs with its own files.
compose() {
  local folder="$RELEASES/$1" digest=$2 seconds=$3
  shift 3
  (
    # Not as arguments: everybody on the machine can read those.
    for name in "${!SETTINGS[@]}"; do export "$name=${SETTINGS[$name]}"; done
    export STAGING_RELEASE_IMAGE="$REPOSITORY@$digest" STAGING_SERVER_DATABASE_URL="$SERVER_DATABASE_URL"
    limited "$seconds" docker compose --progress plain --env-file /dev/null --project-name "$PROJECT" \
      --project-directory "$folder" --file "$folder/compose.yaml" "$@"
  )
}

# Containers of the stand as lines "id|service|state|name".
list_containers() {
  dock ps --all --no-trunc --filter "label=$PROJECT_LABEL=$PROJECT" \
    --format "{{.ID}}|{{.Label \"$SERVICE_LABEL\"}}|{{.State}}|{{.Names}}"
}

running_container() {
  local id service state rest
  while IFS='|' read -r id service state rest; do
    if [[ $service == "$1" && $state == running ]]; then
      printf '%s' "$id"
      return 0
    fi
  done < <(list_containers)
  return 1
}

# Stops the programs that work with the database. The page stays, and so does the database.
stop_programs() {
  local id service state rest list
  local -a ids=()
  list=$(list_containers) || return 1
  while IFS='|' read -r id service state rest; do
    case $service in
      '' | database | web) ;;
      *) if [[ $state != exited && $state != created ]]; then ids+=("$id"); fi ;;
    esac
  done < <(printf '%s\n' "$list")
  ((${#ids[@]} == 0)) || run dock stop "${ids[@]}"
}

# Removes the containers, whatever state a killed call has left them in: also a migration that is still at work, and a psql in
# the container of the database. The data are in the volume. Without "all" the page stays, if there is exactly one and it is whole.
remove_containers() {
  local mode=${1:-} attempt id service state name list webs
  local -a ids
  for attempt in 1 2 3; do
    ids=()
    webs=0
    list=$(list_containers) || return 1
    while IFS='|' read -r id service state name; do
      if [[ $service == web ]]; then webs=$((webs + 1)); fi
    done < <(printf '%s\n' "$list")
    while IFS='|' read -r id service state name; do
      [[ -n $id ]] || continue
      # Compose gives a container another name for as long as it takes the place of an older one.
      if [[ $mode != all && $service == web && $webs == 1 && $name == "$PROJECT-web-1" ]]; then continue; fi
      ids+=("$id")
    done < <(printf '%s\n' "$list")
    ((${#ids[@]} > 0)) || return 0
    # First in peace: the database writes everything down. What it says is of no interest, the next look counts.
    dock stop "${ids[@]}" > /dev/null 2>&1
    dock rm --force "${ids[@]}" > /dev/null 2>&1
  done
  say "Не удалось убрать контейнеры стенда (попыток: $attempt)."
  return 1
}

# Puts the name of the volume with the database into VOLUME, or nothing if there is none. "I do not know" is a failure and not
# "there is none": the script may take a new volume away again, but never one that was there before.
find_volume() {
  local list
  list=$(dock volume ls --format '{{.Name}}') || {
    say 'Docker не отвечает.'
    return 1
  }
  VOLUME=''
  if [[ $'\n'$list$'\n' == *$'\n'"${PROJECT}_$DATABASE_VOLUME"$'\n'* ]]; then VOLUME="${PROJECT}_$DATABASE_VOLUME"; fi
}

# What a killed call may have left besides the containers of Compose.
remove_file_holders() {
  local id
  while read -r id; do
    if [[ -n $id ]]; then dock rm --force "$id" > /dev/null 2>&1; fi
  done < <(dock ps --all --quiet --filter "label=$FILES_LABEL=$PROJECT")
}

# --- Database ----------------------------------------------------------------------------------------------------------------

# rms is the database of the stand, rms_before its copy from before the update. Settings of the database itself (alter database
# ... set) would not get into a copy, so migrations must not use them.

readonly SQL_COPY="
set client_min_messages = warning;
select pg_terminate_backend(pid) from pg_stat_activity where datname = 'rms' and pid <> pg_backend_pid();
drop database if exists rms_before with (force);
create database rms_before template rms;
"
# Two steps, and a call may be killed between them. Then there is only the copy, and the second try goes on with that. Without
# a copy everything has been put back already.
readonly SQL_PUT_BACK="
set client_min_messages = warning;
select exists (select from pg_database where datname = 'rms_before') as has_copy \\gset
\\if :has_copy
drop database if exists rms with (force);
alter database rms_before rename to rms;
\\endif
"
readonly SQL_DROP_COPY="
set client_min_messages = warning;
drop database if exists rms_before with (force);
"
readonly SQL_MAKE_ANEW="
set client_min_messages = warning;
drop database if exists rms_before with (force);
drop database if exists rms with (force);
create database rms;
"
# The container knows the password already, so it does not have to be passed on. A failed statement must not get it into the log.
readonly SQL_SET_PASSWORD="
set log_min_error_statement = panic;
\\getenv owner_password POSTGRES_PASSWORD
alter role rms password :'owner_password';
"

# sql TEXT: next to the database rms, not inside of it.
sql() {
  local container
  if ! container=$(running_container database); then
    printf 'база данных не запущена\n'
    return 1
  fi
  printf '%s' "$1" | limited "$SQL_SECONDS" docker exec --interactive "$container" \
    psql --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 --username rms --dbname postgres --output /dev/null
}

change_databases() {
  local what=$1 text=$2
  run sql "$text" && return 0
  reason_of_output "$what"
  return 1
}

start_database() {
  run compose "$1" "$2" $((DATABASE_START_SECONDS + 30)) up --wait --wait-timeout "$DATABASE_START_SECONDS" database && return 0
  reason_of_output 'база данных не запустилась'
  return 1
}

# --- A version ---------------------------------------------------------------------------------------------------------------

# Prints what is wrong with the version, or nothing.
find_problem() {
  local container output
  if ! container=$(running_container web); then
    printf 'веб-часть не запущена'
    return 1
  fi
  # Inside of the container, because only there the page needs no password.
  output=$(dock exec "$container" node scripts/staging-health.ts "$1" 2>&1) && return 0
  printf '%s' "${output##*$'\n'}"
  return 1
}

# How often Docker has started programs of the stand again after they had ended.
count_restarts() {
  local id rest count sum=0
  local -a ids=()
  while IFS='|' read -r id rest; do
    if [[ -n $id ]]; then ids+=("$id"); fi
  done < <(list_containers)
  if ((${#ids[@]} > 0)); then
    while read -r count; do sum=$((sum + count)); done < <(dock inspect --format '{{.RestartCount}}' "${ids[@]}" 2> /dev/null)
  fi
  printf '%s' "$sum"
}

show_logs() {
  local id service rest
  while IFS='|' read -r id service rest; do
    [[ -n $id ]] || continue
    say "Последние строки программы $service:"
    dock logs --tail "$LOG_LINES" "$id" 2>&1 | say_lines
  done < <(list_containers)
}

wait_until_healthy() {
  local version=$1 deadline restarts problem
  restarts=$(count_restarts)
  deadline=$((SECONDS + SETTINGS[STAGING_START_SECONDS]))
  while ! problem=$(find_problem "$version"); do
    if (($(count_restarts) - restarts >= RESTARTS_OF_BROKEN)); then
      REASON="программа завершается сразу после запуска ($problem)"
      return 1
    fi
    if ((SECONDS >= deadline)); then
      REASON="версия не заработала за ${SETTINGS[STAGING_START_SECONDS]} с ($problem)"
      return 1
    fi
    sleep 1
  done
}

# bring_up VERSION DIGEST [COMMAND...]: the database, its migrations, all programs. The command takes the place of the usual
# preparation. Only a version that works as a whole is a success, otherwise REASON says why.
bring_up() {
  local version=$1 digest=$2
  shift 2
  start_database "$version" "$digest" || return 1
  # Somebody may have changed it in staging.env since the volume was made.
  change_databases 'не удалось задать пароль базы' "$SQL_SET_PASSWORD" || return 1
  if ! run compose "$version" "$digest" "$MIGRATION_SECONDS" run --rm --no-deps -T migration "$@"; then
    reason_of_output 'не удалось подготовить базу'
    return 1
  fi
  if ! run compose "$version" "$digest" $((DOCKER_SECONDS + SETTINGS[STAGING_START_SECONDS])) up --detach --remove-orphans; then
    reason_of_output 'не удалось запустить программы'
    show_logs
    return 1
  fi
  wait_until_healthy "$version" && return 0
  show_logs
  return 1
}

# With the data as they are: nothing is added to them. The structure is already the one of this version, so only the password
# of the server is set.
bring_up_current() {
  bring_up "$CURRENT_VERSION" "$CURRENT_DIGEST" node scripts/migrate.ts
}

# --- What has been begun gets finished ---------------------------------------------------------------------------------------

clean_images() {
  local repository digest id
  local -A kept=() removed=()
  while read -r repository digest id; do
    if [[ $repository == "$REPOSITORY" && -n $digest && ($digest == "$CURRENT_DIGEST" || $digest == "$PREVIOUS_DIGEST") ]]; then kept[$id]=yes; fi
  done < <(list_images)
  # Docker has not said which one is needed, so none is thrown away.
  if [[ -n $CURRENT_DIGEST && ${#kept[@]} == 0 ]]; then return 0; fi
  while read -r repository digest id; do
    if [[ $repository == "$REPOSITORY" && -z ${kept[$id]:-} && -z ${removed[$id]:-} ]]; then
      removed[$id]=yes
      # Without force: an image that somebody else has given a name too, or that is in use, stays.
      run dock image rm "$id" || say "Образ $id остался."
    fi
  done < <(list_images)
}

list_images() {
  dock image ls --all --no-trunc --digests --format '{{.Repository}} {{.Digest}} {{.ID}}'
}

clean_releases() {
  local folder version
  for folder in "$RELEASES"/* "$RELEASES"/.new; do
    version=${folder##*/}
    if [[ -d $folder && $version != "$CURRENT_VERSION" && $version != "$PREVIOUS_VERSION" ]]; then rm -rf -- "$folder"; fi
  done
}

clean_up() {
  clean_images
  clean_releases
}

# In one step: whoever calls it at this moment gets the old one or the new one. This very call goes on with the old one.
install_script() {
  local source="$RELEASES/$CURRENT_VERSION/staging.sh" target="$HOME_DIR/staging.sh"
  cmp -s -- "$source" "$target" && return 0
  if cp -- "$source" "$target.new" && chmod 755 "$target.new" && sync "$target.new" && mv -f -- "$target.new" "$target"; then return 0; fi
  say "Не удалось обновить $target."
  return 1
}

finish_update() {
  if ! find_problem "$CURRENT_VERSION" > /dev/null; then
    bring_up_current || return 1
  fi
  install_script || return 1
  change_databases 'не удалось удалить копию базы' "$SQL_DROP_COPY" || return 1
  clean_up
  TASK=''
  save_state
}

finish_start() {
  bring_up_current || return 1
  # It may be the end of a way back, and then the version that has failed is still here.
  clean_up
  TASK=''
  save_state
}

# Everything from the beginning, so it does not matter how far an earlier try has come.
finish_reset() {
  remove_containers || return 1
  start_database "$CURRENT_VERSION" "$CURRENT_DIGEST" || return 1
  change_databases 'не удалось создать базу заново' "$SQL_MAKE_ANEW" || return 1
  bring_up "$CURRENT_VERSION" "$CURRENT_DIGEST" || return 1
  TASK=''
  save_state
}

# There was nothing before, so nothing is left.
undo_install() {
  remove_containers all || return 1
  find_volume || return 1
  if [[ -n $VOLUME ]]; then run dock volume rm "$VOLUME" || return 1; fi
  clean_up
  TASK='' NEXT_VERSION='' NEXT_DIGEST=''
  save_state
}

# Puts the database back and starts the version from before the update with its own files.
go_back() {
  local version=${CURRENT_VERSION:-$NEXT_VERSION} digest=${CURRENT_DIGEST:-$NEXT_DIGEST}
  if [[ $TASK == installing ]]; then
    say 'Убираю то, что успело появиться: стенда до этого не было.'
    undo_install
    return
  fi
  say 'Возвращаю прежнюю версию и данные.'
  remove_containers || return 1
  start_database "$version" "$digest" || return 1
  if [[ $TASK == changing ]]; then
    change_databases 'не удалось вернуть базу из копии' "$SQL_PUT_BACK" || return 1
  else
    change_databases 'не удалось удалить копию базы' "$SQL_DROP_COPY" || return 1
  fi
  TASK=start NEXT_VERSION='' NEXT_DIGEST=''
  # Somebody else's database without a version: it is as it was, and there is nothing to start.
  if [[ -z $CURRENT_VERSION ]]; then
    remove_containers all || return 1
    TASK=''
    save_state
    return
  fi
  # If the disk is full, the next call does the same once more. There is no copy any more, so the data stay as they are.
  save_state
  finish_start || return 1
  say "Снова работает версия $CURRENT_VERSION."
}

# Finishes what an earlier call has begun. Success: nothing is left to do.
recover() {
  local task=$TASK
  REASON=''
  case $task in
    '') return 0 ;;
    installing | copying | changing)
      say 'Прошлое обновление прервано.'
      go_back
      ;;
    finishing)
      say "Версия $CURRENT_VERSION уже работает, осталось убрать лишнее."
      finish_update
      ;;
    start)
      say "Запускаю версию $CURRENT_VERSION."
      finish_start
      ;;
    reset)
      say 'Создаю данные стенда заново.'
      finish_reset
      ;;
    *) die "в $STATE_FILE неизвестное состояние $task" ;;
  esac && return 0
  say "Не получилось: ${REASON:-причина строками выше}."
  return 1
}

# --- A new version -----------------------------------------------------------------------------------------------------------

ask_registry() {
  curl --disable --silent --show-error --max-time "$REGISTRY_SECONDS" --write-out '\nstatus: %{http_code}\n' "$@" 2>&1
}

# Asks which image the tag names now and puts its digest into DIGEST. Without a key: the images are open to everybody.
resolve_digest() {
  local path=${REPOSITORY#*/} host=${REPOSITORY%%/*} tag=${SETTINGS[STAGING_IMAGE]##*:} scheme=https
  local url answer realm service scope token
  # Docker does not ask for encryption either as long as the registry is on this machine.
  if [[ $host =~ ^(127\.[0-9.]+|localhost)(:[0-9]+)?$ ]]; then scheme=http; fi
  url="$scheme://$host/v2/$path/manifests/$tag"
  answer=$(ask_registry --proto "=$scheme" --head --header "Accept: $MANIFESTS" "$url") || {
    registry_is_away "$answer"
    return 1
  }
  shopt -s nocasematch
  if [[ $answer == *'status: 401'* && $answer =~ www-authenticate:\ *bearer\ ([^$'\r\n']+) ]]; then
    local challenge=${BASH_REMATCH[1]}
    [[ $challenge =~ realm=\"([^\"]+)\" ]] && realm=${BASH_REMATCH[1]}
    [[ $challenge =~ service=\"([^\"]+)\" ]] && service=${BASH_REMATCH[1]}
    [[ $challenge =~ scope=\"([^\"]+)\" ]] && scope=${BASH_REMATCH[1]}
    answer=$(ask_registry --proto "=$scheme" --get --data-urlencode "service=${service:-}" \
      --data-urlencode "scope=${scope:-repository:$path:pull}" "${realm:-}") || {
      shopt -u nocasematch
      registry_is_away "$answer"
      return 1
    }
    if [[ $answer =~ \"(access_)?token\":\ *\"([^\"]+)\" ]]; then
      token=${BASH_REMATCH[2]}
      # Everybody gets such a token, but even so it is not for the list of processes.
      answer=$(printf 'header = "Authorization: Bearer %s"\n' "$token" |
        ask_registry --proto "=$scheme" --config - --head --header "Accept: $MANIFESTS" "$url") || {
        shopt -u nocasematch
        registry_is_away "$answer"
        return 1
      }
    fi
  fi
  DIGEST=''
  if [[ $answer == *'status: 200'* && $answer =~ docker-content-digest:\ *(sha256:[0-9a-f]{64}) ]]; then DIGEST=${BASH_REMATCH[1]}; fi
  shopt -u nocasematch
  [[ -n $DIGEST ]] && return 0
  say "Реестр не отдаёт ${SETTINGS[STAGING_IMAGE]} (ответ ${answer##*status: }). Есть ли там такая метка и открыт ли пакет для всех?"
  return 1
}

registry_is_away() {
  local answer=${1%$'\n'status:*}
  say "Реестр образов не отвечает: ${answer//$'\n'/ }"
}

# The smaller one of two places: where Docker keeps images and where this folder is.
has_space() {
  local root folder kilobytes free=''
  root=$(dock info --format '{{.DockerRootDir}}' 2> /dev/null) || {
    say 'Docker не отвечает.'
    return 1
  }
  for folder in "$HOME_DIR" "$root"; do
    # The folder of Docker may be closed for this user.
    { read -r && read -r kilobytes; } < <(df --output=avail --block-size=1K -- "$folder" 2> /dev/null) || continue
    if [[ -z $free ]] || ((kilobytes < free)); then free=$kilobytes; fi
  done
  if [[ -z $free ]]; then
    say 'Не удалось узнать, сколько места на диске.'
    return 1
  fi
  ((free >= SETTINGS[STAGING_MIN_FREE_GB] * KB_IN_GB)) && return 0
  say "На диске свободно $((free / KB_IN_GB)) ГБ, а нужно ${SETTINGS[STAGING_MIN_FREE_GB]} ГБ. Новая версия подождёт."
  return 1
}

fetch_image() {
  dock image inspect "$1" > /dev/null 2>&1 && return 0
  run limited "$PULL_SECONDS" docker pull --quiet "$1" && return 0
  say "Не удалось скачать $1. Попробую ещё раз в следующий раз."
  return 1
}

# Puts the version of the image into NEXT_VERSION. Here and in take_files a REASON is only what is wrong with the version. Without
# it the machine is to blame, and the version is tried again.
read_version() {
  local line variables
  NEXT_VERSION=''
  variables=$(dock image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$REPOSITORY@$NEXT_DIGEST") || return 1
  while IFS= read -r line; do
    if [[ $line == RMS_VERSION=* ]]; then NEXT_VERSION=${line#*=}; fi
  done < <(printf '%s\n' "$variables")
  [[ $NEXT_VERSION =~ ^[0-9a-f]{40}$ ]] && return 0
  NEXT_VERSION=''
  REASON='в образе нет номера версии'
  return 1
}

# Copies the files of the version out of its image.
take_files() {
  local folder="$RELEASES/$NEXT_VERSION" fresh="$RELEASES/.new" container file status
  # The same commit once more, in another image. The stand works with these files, and they are the same.
  if [[ $NEXT_VERSION == "$CURRENT_VERSION" && -d $folder ]]; then return 0; fi
  rm -rf -- "$fresh"
  mkdir -p -- "$fresh" || return 1
  # It is never started.
  container=$(dock create --label "$FILES_LABEL=$PROJECT" --network none "$REPOSITORY@$NEXT_DIGEST" true) || return 1
  run dock cp --quiet "$container:$FILES_IN_IMAGE/." "$fresh"
  status=$?
  dock rm --force "$container" > /dev/null 2>&1
  if ((status != 0)); then
    # Either the folder is not there, or it could not be copied. A folder that is not there will not appear.
    if [[ $OUTPUT == *'Could not find the file'* ]]; then REASON="в образе нет папки $FILES_IN_IMAGE"; fi
    return 1
  fi
  for file in compose.yaml Caddyfile staging.sh; do
    [[ -s $fresh/$file ]] && continue
    REASON="в образе нет файла $FILES_IN_IMAGE/$file"
    return 1
  done
  if ! run bash -n "$fresh/staging.sh"; then
    reason_of_output 'в staging.sh ошибка'
    return 1
  fi
  rm -rf -- "$folder" && mv -- "$fresh" "$folder" && sync "$RELEASES"
}

# The new version takes the place of the current one. After a failure REASON says why, and TASK how far it has come.
replace_version() {
  if [[ $TASK == copying ]]; then
    say 'Останавливаю сервер и кассу, копирую базу.'
    REASON='не удалось остановить программы'
    stop_programs || return 1
    start_database "${CURRENT_VERSION:-$NEXT_VERSION}" "${CURRENT_DIGEST:-$NEXT_DIGEST}" || return 1
    change_databases 'не удалось скопировать базу' "$SQL_COPY" || return 1
    TASK=changing
    if ! save_state; then
      # The new version has not begun, so there is nothing to put back.
      TASK=copying REASON='не удалось записать состояние стенда'
      return 1
    fi
  fi
  say "Запускаю версию $NEXT_VERSION."
  bring_up "$NEXT_VERSION" "$NEXT_DIGEST"
}

# From here on it is the current one. Everything before this moment leads back, everything after it forward.
declare_winner() {
  PREVIOUS_VERSION=$CURRENT_VERSION PREVIOUS_DIGEST=$CURRENT_DIGEST
  CURRENT_VERSION=$NEXT_VERSION CURRENT_DIGEST=$NEXT_DIGEST CURRENT_SINCE=$(now)
  if [[ $FAILED_DIGEST == "$CURRENT_DIGEST" ]]; then FAILED_VERSION='' FAILED_DIGEST='' FAILED_AT='' FAILED_REASON=''; fi
  NEXT_VERSION='' NEXT_DIGEST='' TASK=finishing
  save_state && return 0
  load_state
  REASON='не удалось записать состояние стенда'
  return 1
}

# In one line, short enough for "status" and without secrets.
remember_failure() {
  local reason
  mask "$REASON"
  reason=${MASKED//[[:cntrl:]]/ }
  if ((${#reason} > REASON_BYTES)); then
    reason=${reason:0:REASON_BYTES}
    # Half of a Russian letter is no letter.
    while [[ $reason == *[!\ -~] ]]; do reason=${reason%?}; done
    reason+='...'
  fi
  FAILED_VERSION=${NEXT_VERSION:-неизвестная} FAILED_DIGEST=$NEXT_DIGEST FAILED_AT=$(now) FAILED_REASON=$reason
  say "Версия ${FAILED_VERSION} не запустилась: $reason"
  save_state
}

update_to() {
  local image others
  NEXT_DIGEST=$1
  REASON=''
  has_space || return 1
  say "Есть новая версия: $NEXT_DIGEST"
  fetch_image "$REPOSITORY@$NEXT_DIGEST" || return 1
  remove_file_holders
  if ! read_version || ! take_files; then
    if [[ -z $REASON ]]; then
      say 'Не удалось достать файлы из образа. Попробую ещё раз в следующий раз.'
      return 1
    fi
    remember_failure
    clean_up
    return 1
  fi
  # Also the image of the database: once the programs are stopped, nothing may depend on the network any more.
  if ! others=$(compose "$NEXT_VERSION" "$NEXT_DIGEST" "$DOCKER_SECONDS" config --images 2> /dev/null); then
    run compose "$NEXT_VERSION" "$NEXT_DIGEST" "$DOCKER_SECONDS" config --quiet
    reason_of_output 'compose.yaml не читается'
    remember_failure
    clean_up
    return 1
  fi
  while read -r image; do
    if [[ -n $image ]]; then fetch_image "$image" || return 1; fi
  done < <(printf '%s\n' "$others")

  find_volume || return 1
  if [[ -z $CURRENT_VERSION && -z $VOLUME ]]; then TASK=installing; else TASK=copying; fi
  if ! save_state; then
    # Nothing has happened yet, and it is not the fault of the version.
    load_state
    return 1
  fi
  if replace_version && declare_winner; then
    say "Версия $CURRENT_VERSION работает."
    finish_update
    return
  fi
  remember_failure
  go_back || say "Прежняя версия не вернулась: ${REASON:-причина строками выше}. Следующий вызов попробует ещё раз."
  return 1
}

# --- Commands ----------------------------------------------------------------------------------------------------------------

update() {
  local again=${1:-} is_whole=yes
  if [[ -n $STOPPED ]]; then
    say_to_person 'Стенд остановлен командой stop. Запустить: staging.sh start'
    return 0
  fi
  recover || is_whole=''
  # A database that has not been put back is not for a new version. A version that does not start or reset may get a better one.
  case $TASK in
    '' | start | reset) ;;
    *) return 1 ;;
  esac
  resolve_digest || return 1
  if [[ $DIGEST == "$CURRENT_DIGEST" ]]; then
    [[ -n $is_whole ]] || return 1
    say_to_person "Новой версии нет, работает $CURRENT_VERSION."
    return 0
  fi
  if [[ $DIGEST == "$FAILED_DIGEST" && $again != --again ]]; then
    [[ -n $is_whole ]] || return 1
    say_to_person "Версия $FAILED_VERSION уже не запустилась. Попробовать ещё раз: staging.sh update --again"
    return 0
  fi
  update_to "$DIGEST"
}

require_installed() {
  [[ -n $CURRENT_VERSION ]] || die 'стенд ещё не установлен. Установить: staging.sh update'
}

reset() {
  [[ -z $STOPPED ]] || die 'стенд остановлен. Сначала: staging.sh start'
  # An update that was interrupted leads back first. A version that only does not start may be helped by new data.
  case $TASK in
    '' | start | reset) ;;
    *) recover || return 1 ;;
  esac
  require_installed
  TASK=reset
  save_state || return 1
  recover || return 1
  say 'Данные созданы заново, стенд работает.'
}

stop() {
  local id service state rest list
  local -a ids=()
  if [[ -z $TASK ]]; then require_installed; fi
  STOPPED=yes
  save_state || return 1
  list=$(list_containers) || die 'Docker не отвечает'
  while IFS='|' read -r id service state rest; do
    if [[ -n $id && $state != exited && $state != created ]]; then ids+=("$id"); fi
  done < <(printf '%s\n' "$list")
  if ((${#ids[@]} > 0)); then run dock stop "${ids[@]}" || return 1; fi
  say 'Стенд остановлен, данные сохранены. Запустить: staging.sh start'
}

start() {
  # An update that was interrupted before the stop is finished first, and it starts everything as well.
  if [[ -z $TASK ]]; then
    require_installed
    TASK=start
  fi
  STOPPED=''
  save_state || return 1
  recover || return 1
  require_installed
  say "Стенд работает, версия $CURRENT_VERSION."
}

# Only reads, so it needs no lock and tells the truth also during an update.
status() {
  local problem
  if [[ -z $CURRENT_VERSION ]]; then
    say 'Стенд не установлен.'
  else
    say "Версия: $CURRENT_VERSION, с $CURRENT_SINCE"
    say "Прежняя версия: ${PREVIOUS_VERSION:-не было}"
  fi
  if [[ -n $FAILED_DIGEST ]]; then say "Не запустилась: $FAILED_VERSION, $FAILED_AT, $FAILED_REASON"; fi
  if [[ -n $STOPPED ]]; then
    say 'Состояние: остановлен командой stop'
    return 1
  fi
  if [[ -n $TASK ]]; then say "Состояние: начатое не закончено ($TASK)"; fi
  [[ -n $CURRENT_VERSION ]] || return 1
  if ! problem=$(find_problem "$CURRENT_VERSION"); then
    say "Состояние: не в порядке, $problem"
    return 1
  fi
  [[ -z $TASK ]] || return 1
  say 'Состояние: всё в порядке'
}

take_lock() {
  # The commands started from here hold it too. If only this script is killed, nobody else begins before they have ended.
  exec 9>> "$HOME_DIR/lock" || die "не удалось открыть $HOME_DIR/lock"
  flock --wait "$LOCK_SECONDS" 9 && return 0
  if [[ $1 == update ]]; then
    say 'Обновление уже идёт.'
    exit 0
  fi
  die 'стенд сейчас занят другой командой. Повторите, когда она закончится'
}

main() {
  local tool
  case "$*" in
    update | 'update --again' | reset | status | stop | start) ;;
    *)
      usage
      exit 2
      ;;
  esac
  for tool in docker curl flock timeout; do
    command -v "$tool" > /dev/null || die "на этом компьютере нет программы $tool"
  done
  HOME_DIR=${RMS_STAGING_HOME:-$(dirname -- "${BASH_SOURCE[0]}")}
  HOME_DIR=$(cd -- "$HOME_DIR" && pwd -P) || die 'нет папки стенда'
  STATE_FILE="$HOME_DIR/state"
  RELEASES="$HOME_DIR/releases"
  readonly HOME_DIR STATE_FILE RELEASES
  read_settings
  if [[ $1 != status ]]; then
    take_lock "$1"
    mkdir -p -- "$RELEASES" || die "не удалось создать $RELEASES"
    trap 'say "Прервано. Следующий вызов закончит начатое."; exit 143' TERM HUP
    trap 'say "Прервано. Следующий вызов закончит начатое."; exit 130' INT
  fi
  load_state
  "$@"
}

main "$@"
exit
