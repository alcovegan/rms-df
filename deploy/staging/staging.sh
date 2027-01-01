#!/usr/bin/env bash
# Script: the only command of staging on the server: brings up new versions, goes back from bad ones, resets the data.
#
# Created: 2026-12-30
# Last updated: 2026-12-30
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
# Outputs: lines with a time for the journal, none if nothing has happened. Exit code 0 all right, 1 something is wrong, 2 wrong
#   usage.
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
readonly PROBE_SECONDS=10          # is Docker there at all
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
  # Through pipes everywhere: a here-string may need a file, and the disk may be full.
  while IFS= read -r line; do
    line=${line//$'\r'/}
    if [[ -n ${line//[[:space:]]/} ]]; then say "  | $line"; fi
  done
}

# Runs a command and keeps what it says in OUTPUT. Only the first failure of a version prints that.
run() {
  OUTPUT=$("$@" 2>&1)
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
  [STAGING_GROUP]=M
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
  require_setting STAGING_GROUP '^[MC]$' 'нужна латинская буква M или C'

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
#   installing  a version comes up with new data, there is nothing to put back
#   copying     the programs are stopped, the database is being copied, the new version has not touched it yet
#   changing    the copy is complete, the new version may have changed the database
#   start       the current version has to come up with the data that are there, then what is left of an update is removed
#   reset       the data have to be made anew
# Whoever is stuck in "start" or "reset" is helped by a newer version, and "reset" helps in every state.
readonly STATE_FIELDS=(
  CURRENT_VERSION CURRENT_DIGEST CURRENT_SINCE PREVIOUS_VERSION PREVIOUS_DIGEST
  FAILED_VERSION FAILED_DIGEST FAILED_AT FAILED_REASON
  STOPPED TASK NEXT_VERSION NEXT_DIGEST
)
readonly STATE_END='END=yes'
readonly VERSION_PATTERN='^[0-9a-f]{40}$' DIGEST_PATTERN='^sha256:[0-9a-f]{64}$'

load_state() {
  local name line
  for name in "${STATE_FIELDS[@]}"; do printf -v "$name" '%s' ''; done
  IS_DAMAGED=''
  [[ -e $STATE_FILE ]] || return 0
  IS_DAMAGED=yes
  while IFS= read -r line; do
    if [[ $line == "$STATE_END" ]]; then IS_DAMAGED=''; fi
    for name in "${STATE_FIELDS[@]}"; do
      if [[ $line == "$name="* ]]; then printf -v "$name" '%s' "${line#*=}"; fi
    done
  done < "$STATE_FILE"
  # Half of a version is none.
  [[ $CURRENT_VERSION =~ $VERSION_PATTERN && $CURRENT_DIGEST =~ $DIGEST_PATTERN ]] || CURRENT_VERSION='' CURRENT_DIGEST=''
  [[ $PREVIOUS_VERSION =~ $VERSION_PATTERN && $PREVIOUS_DIGEST =~ $DIGEST_PATTERN ]] || PREVIOUS_VERSION='' PREVIOUS_DIGEST=''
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
  REASON="не удалось записать $STATE_FILE"
  HAS_MACHINE_FAILED=yes
  say "Не удалось записать $STATE_FILE. Есть ли место на диске?"
  return 1
}

now() {
  printf '%(%Y-%m-%d %H:%M)T' -1
}

# --- Docker ------------------------------------------------------------------------------------------------------------------

# call_docker SECONDS ARGUMENTS...
call_docker() {
  local status
  # In the foreground: otherwise Ctrl+C would not reach the command.
  timeout --foreground --kill-after=10 "$1" docker "${@:2}"
  status=$?
  # A file and no variable: this may run in a subshell.
  if ((status != 0)) && ! timeout --foreground --kill-after=5 "$PROBE_SECONDS" docker version < /dev/null > /dev/null 2>&1; then
    { : > "$DOCKER_AWAY"; } 2> /dev/null
  fi
  return "$status"
}

dock() {
  call_docker "$DOCKER_SECONDS" "$@"
}

# For questions whose answer is used here. What goes wrong with them is told in our own words.
ask_docker() {
  dock "$@" 2> /dev/null
}

forget_trouble() {
  REASON='' HAS_MACHINE_FAILED=''
  rm -f -- "$DOCKER_AWAY"
}

# After a failure: Docker has been away, or the disk is full. Then it says nothing about the version.
is_machine_to_blame() {
  [[ -n $HAS_MACHINE_FAILED || -e $DOCKER_AWAY ]] || ! has_space
}

# compose VERSION DIGEST SECONDS ARGUMENTS...: every version runs with its own files.
compose() {
  local folder="$RELEASES/$1" digest=$2 seconds=$3
  shift 3
  (
    # Not as arguments: everybody on the machine can read those.
    for name in "${!SETTINGS[@]}"; do export "$name=${SETTINGS[$name]}"; done
    export STAGING_RELEASE_IMAGE="$REPOSITORY@$digest" STAGING_SERVER_DATABASE_URL="$SERVER_DATABASE_URL"
    call_docker "$seconds" compose --progress plain --env-file /dev/null --project-name "$PROJECT" \
      --project-directory "$folder" --file "$folder/compose.yaml" "$@"
  )
}

# find_containers OPTIONS...: containers of the stand in any state.
find_containers() {
  ask_docker ps --all --no-trunc --filter "label=$PROJECT_LABEL=$PROJECT" "$@"
}

# Prints "id|service".
list_services() {
  find_containers --format "{{.ID}}|{{.Label \"$SERVICE_LABEL\"}}"
}

running_container() {
  local id
  id=$(find_containers --quiet --filter "label=$SERVICE_LABEL=$1" --filter status=running) && [[ -n $id ]] && printf '%s' "${id%%$'\n'*}"
}

# Stops the programs that work with the database. The page stays, and so does the database.
stop_programs() {
  local id service list
  local -a ids=()
  list=$(list_services) || return 1
  while IFS='|' read -r id service; do
    if [[ -n $id && $service != database && $service != web ]]; then ids+=("$id"); fi
  done < <(printf '%s\n' "$list")
  ((${#ids[@]} == 0)) || run dock stop "${ids[@]}"
}

# Removes all containers, whatever state a killed call has left them in: also a migration that is still at work, and a psql in
# the container of the database. The data are in the volume.
remove_containers() {
  local list
  local -a ids
  REASON='не удалось убрать контейнеры стенда'
  for _ in 1 2 3; do
    list=$(find_containers --quiet) || return 1
    [[ -n $list ]] || return 0
    mapfile -t ids < <(printf '%s\n' "$list")
    # First in peace: the database writes everything down. What Docker says is of no interest, the next look counts.
    dock stop "${ids[@]}" > /dev/null 2>&1
    dock rm --force "${ids[@]}" > /dev/null 2>&1
  done
  return 1
}

# Puts the name of the volume with the database into VOLUME, or nothing if there is none. "I do not know" is a failure and not
# "there is none": nobody may take a volume for a new one that was there before.
find_volume() {
  local list
  REASON='Docker не отвечает'
  list=$(ask_docker volume ls --format '{{.Name}}') || {
    HAS_MACHINE_FAILED=yes
    return 1
  }
  VOLUME=''
  if [[ $'\n'$list$'\n' == *$'\n'"${PROJECT}_$DATABASE_VOLUME"$'\n'* ]]; then VOLUME="${PROJECT}_$DATABASE_VOLUME"; fi
}

# Everything that people have recorded, and PostgreSQL itself with it.
remove_data() {
  remove_containers && find_volume || return 1
  [[ -n $VOLUME ]] || return 0
  run dock volume rm "$VOLUME" && return 0
  reason_of_output 'не удалось удалить том базы'
  return 1
}

# What a killed call may have left besides the containers of Compose.
remove_file_holders() {
  local id
  while read -r id; do
    if [[ -n $id ]]; then dock rm --force "$id" > /dev/null 2>&1; fi
  done < <(ask_docker ps --all --quiet --filter "label=$FILES_LABEL=$PROJECT")
}

# --- Database ----------------------------------------------------------------------------------------------------------------

# rms is the database of the stand, rms_before its copy from before the update. Settings of the database itself (alter database
# ... set) would not get into a copy, so migrations must not use them.

# If only the copy is there, it is the database: a way back was cut off, and "state" does not know about it any more.
readonly SQL_KEEP_LAST="
set client_min_messages = warning;
select not exists (select from pg_database where datname = 'rms') as is_lost \\gset
\\if :is_lost
alter database rms_before rename to rms;
\\endif
"
readonly SQL_COPY="$SQL_KEEP_LAST
select pg_terminate_backend(pid) from pg_stat_activity where datname = 'rms' and pid <> pg_backend_pid();
drop database if exists rms_before with (force);
create database rms_before template rms;
"
readonly SQL_DROP_COPY="$SQL_KEEP_LAST
drop database if exists rms_before with (force);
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
  printf '%s' "$1" | call_docker "$SQL_SECONDS" exec --interactive "$container" \
    psql --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 --username rms --dbname postgres --output /dev/null
}

change_databases() {
  local what=$1 text=$2
  run sql "$text" && return 0
  reason_of_output "$what"
  return 1
}

start_database() {
  if [[ ! -s $RELEASES/$1/compose.yaml ]]; then take_files "$1" "$2" || return 1; fi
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
  local count sum=0
  local -a ids
  mapfile -t ids < <(find_containers --quiet)
  if ((${#ids[@]} > 0)); then
    while read -r count; do sum=$((sum + count)); done < <(ask_docker inspect --format '{{.RestartCount}}' "${ids[@]}")
  fi
  printf '%s' "$sum"
}

# Once for every version that has failed: soon there will be no containers to ask.
show_details() {
  local id service
  printf '%s\n' "$OUTPUT" | say_lines
  while IFS='|' read -r id service; do
    [[ -n $id ]] || continue
    say "Последние строки программы $service:"
    dock logs --tail "$LOG_LINES" "$id" 2>&1 | say_lines
  done < <(list_services)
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
    return 1
  fi
  OUTPUT=''
  wait_until_healthy "$version"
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
  ask_docker image ls --all --no-trunc --digests --format '{{.Repository}} {{.Digest}} {{.ID}}'
}

clean_releases() {
  local folder version
  for folder in "$RELEASES"/* "$RELEASES"/.new; do
    version=${folder##*/}
    if [[ -d $folder && $version != "$CURRENT_VERSION" && $version != "$PREVIOUS_VERSION" ]]; then rm -rf -- "$folder"; fi
  done
}

clean_up() {
  remove_file_holders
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

# The data stay as they are. Their structure is already the one of this version, so the migration only sets the password of the
# server.
finish_start() {
  find_problem "$CURRENT_VERSION" > /dev/null || bring_up "$CURRENT_VERSION" "$CURRENT_DIGEST" node scripts/migrate.ts || return 1
  install_script || return 1
  change_databases 'не удалось удалить копию базы' "$SQL_DROP_COPY" || return 1
  if [[ $FAILED_DIGEST == "$CURRENT_DIGEST" ]]; then FAILED_VERSION='' FAILED_DIGEST='' FAILED_AT='' FAILED_REASON=''; fi
  clean_up
  TASK=''
  save_state
}

# Everything from the beginning, so it does not matter what is broken and how far an earlier try has come.
finish_reset() {
  remove_data || return 1
  # Which version it was is not known. The next one that comes is a first one.
  if [[ -z $CURRENT_VERSION ]]; then
    TASK=''
    save_state
    return
  fi
  if ! bring_up "$CURRENT_VERSION" "$CURRENT_DIGEST"; then
    if [[ -z $PREVIOUS_VERSION ]] || is_machine_to_blame; then return 1; fi
    remember_failure "$CURRENT_VERSION" "$CURRENT_DIGEST"
    say "Пробую прежнюю, $PREVIOUS_VERSION."
    remove_data && bring_up "$PREVIOUS_VERSION" "$PREVIOUS_DIGEST" || return 1
    CURRENT_VERSION=$PREVIOUS_VERSION CURRENT_DIGEST=$PREVIOUS_DIGEST CURRENT_SINCE=$(now)
    PREVIOUS_VERSION='' PREVIOUS_DIGEST=''
  fi
  TASK=start
  save_state && finish_start
}

# Puts the database back and starts the version from before the update with its own files.
go_back() {
  if [[ $TASK == installing ]]; then
    remove_data || return 1
    # There may be a version whose data were to be made anew. That is still to be done.
    TASK=${CURRENT_VERSION:+reset} NEXT_VERSION='' NEXT_DIGEST=''
    clean_up
    save_state
    return
  fi
  say 'Возвращаю прежнюю версию и данные.'
  remove_containers || return 1
  start_database "${CURRENT_VERSION:-$NEXT_VERSION}" "${CURRENT_DIGEST:-$NEXT_DIGEST}" || return 1
  if [[ $TASK == changing ]]; then
    change_databases 'не удалось вернуть базу из копии' "$SQL_PUT_BACK" || return 1
  else
    change_databases 'не удалось удалить копию базы' "$SQL_DROP_COPY" || return 1
  fi
  TASK=${CURRENT_VERSION:+start} NEXT_VERSION='' NEXT_DIGEST=''
  # If the disk is full, the next call does the same once more. There is no copy any more, so the data stay as they are.
  save_state
  # A database without a known version is as it was, and there is nothing to start.
  if [[ -z $CURRENT_VERSION ]]; then
    remove_containers
    return
  fi
  finish_start && say "Снова работает версия $CURRENT_VERSION."
}

# Finishes what an earlier call has begun. Success: nothing is left to do.
recover() {
  forget_trouble
  case $TASK in
    '') return 0 ;;
    installing | copying | changing) go_back ;;
    start) finish_start ;;
    reset) finish_reset ;;
    *) die "в $STATE_FILE неизвестное состояние $TASK. Поможет staging.sh reset, но он удалит данные" ;;
  esac && return 0
  say "Не удалось закончить начатое ($TASK): ${REASON:-причина неизвестна}"
  return 1
}

# --- A new version -----------------------------------------------------------------------------------------------------------

# Puts the answer into ANSWER, the code of HTTP at its end.
ask_registry() {
  ANSWER=$(curl --disable --silent --show-error --max-time "$REGISTRY_SECONDS" --write-out '\nstatus: %{http_code}\n' "$@" 2>&1) && return 0
  say "Реестр образов не отвечает: ${ANSWER//$'\n'/ }"
  return 1
}

# Asks which image the tag names now and puts its digest into DIGEST. Without a key: the images are open to everybody.
resolve_digest() {
  local path=${REPOSITORY#*/} host=${REPOSITORY%%/*} scheme=https challenge realm='' service='' scope=''
  # Docker does not ask for encryption either as long as the registry is on this machine.
  if [[ $host =~ ^(127\.[0-9.]+|localhost)(:[0-9]+)?$ ]]; then scheme=http; fi
  local -a question=(--proto "=$scheme" --head --header "Accept: $MANIFESTS" "$scheme://$host/v2/$path/manifests/${SETTINGS[STAGING_IMAGE]##*:}")
  ask_registry "${question[@]}" || return 1
  if [[ $ANSWER == *'status: 401'* && $ANSWER =~ [Ww][Ww][Ww]-[Aa]uthenticate:\ *[Bb]earer\ ([^$'\r\n']+) ]]; then
    challenge=${BASH_REMATCH[1]}
    if [[ $challenge =~ realm=\"([^\"]+)\" ]]; then realm=${BASH_REMATCH[1]}; fi
    if [[ $challenge =~ service=\"([^\"]+)\" ]]; then service=${BASH_REMATCH[1]}; fi
    if [[ $challenge =~ scope=\"([^\"]+)\" ]]; then scope=${BASH_REMATCH[1]}; fi
    ask_registry --proto "=$scheme" --get --data-urlencode "service=$service" --data-urlencode "scope=$scope" "$realm" || return 1
    if [[ $ANSWER =~ \"(access_)?token\":\ *\"([^\"]+)\" ]]; then
      # Everybody gets such a token, but even so it is not for the list of processes.
      ask_registry --config - "${question[@]}" < <(printf 'header = "Authorization: Bearer %s"\n' "${BASH_REMATCH[2]}") || return 1
    fi
  fi
  if [[ $ANSWER == *'status: 200'* && $ANSWER =~ [Dd]ocker-[Cc]ontent-[Dd]igest:\ *(sha256:[0-9a-f]{64}) ]]; then
    DIGEST=${BASH_REMATCH[1]}
    return 0
  fi
  say "Реестр не отдаёт ${SETTINGS[STAGING_IMAGE]} (ответ ${ANSWER##*status: }). Есть ли там такая метка и открыт ли пакет для всех?"
  return 1
}

# The smaller one of two places: where Docker keeps images and where this folder is.
has_space() {
  local root folder kilobytes free=''
  root=$(ask_docker info --format '{{.DockerRootDir}}') || {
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
  run call_docker "$PULL_SECONDS" pull --quiet "$1" && return 0
  reason_of_output "не удалось скачать $1"
  HAS_MACHINE_FAILED=yes
  return 1
}

# Puts the version of the image into NEXT_VERSION.
read_version() {
  local line variables
  NEXT_VERSION=''
  REASON='не удалось открыть образ'
  variables=$(ask_docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$REPOSITORY@$NEXT_DIGEST") || return 1
  while IFS= read -r line; do
    if [[ $line == RMS_VERSION=* ]]; then NEXT_VERSION=${line#*=}; fi
  done < <(printf '%s\n' "$variables")
  [[ $NEXT_VERSION =~ $VERSION_PATTERN ]] && return 0
  NEXT_VERSION=''
  REASON='в образе нет номера версии'
  return 1
}

# take_files VERSION DIGEST: copies the files of the version out of its image.
take_files() {
  local folder="$RELEASES/$1" fresh="$RELEASES/.new" container file
  rm -rf -- "$fresh"
  REASON='не удалось достать файлы из образа'
  mkdir -p -- "$fresh" || return 1
  # It is never started.
  container=$(ask_docker create --label "$FILES_LABEL=$PROJECT" --network none "$REPOSITORY@$2" true) || return 1
  run dock cp --quiet "$container:$FILES_IN_IMAGE/." "$fresh" || {
    reason_of_output "$REASON"
    dock rm --force "$container" > /dev/null 2>&1
    return 1
  }
  dock rm --force "$container" > /dev/null 2>&1
  for file in compose.yaml Caddyfile staging.sh; do
    [[ -s $fresh/$file ]] && continue
    REASON="в образе нет файла $FILES_IN_IMAGE/$file"
    return 1
  done
  if ! run bash -n "$fresh/staging.sh"; then
    reason_of_output 'в staging.sh ошибка'
    return 1
  fi
  # A folder counts from the moment it has its name, so by then the files are really on the disk.
  sync "$fresh"/* "$fresh" && rm -rf -- "$folder" && mv -- "$fresh" "$folder" && sync "$RELEASES" && return 0
  REASON='не удалось сохранить файлы версии' HAS_MACHINE_FAILED=yes
  return 1
}

# Everything that needs the network: once the programs are stopped, nothing may depend on it any more.
prepare_version() {
  local image images
  fetch_image "$REPOSITORY@$NEXT_DIGEST" || return 1
  read_version || return 1
  # The same commit once more, in another image: the stand works with these files, and they are the same.
  if [[ $NEXT_VERSION != "$CURRENT_VERSION" ]]; then take_files "$NEXT_VERSION" "$NEXT_DIGEST" || return 1; fi
  if ! images=$(compose "$NEXT_VERSION" "$NEXT_DIGEST" "$DOCKER_SECONDS" config --images 2> /dev/null); then
    run compose "$NEXT_VERSION" "$NEXT_DIGEST" "$DOCKER_SECONDS" config --quiet
    reason_of_output 'compose.yaml не читается'
    return 1
  fi
  while read -r image; do
    if [[ -n $image ]]; then fetch_image "$image" || return 1; fi
  done < <(printf '%s\n' "$images")
  find_volume
}

# The new version takes the place of the current one. After a failure REASON says why, and TASK how far it has come.
replace_version() {
  if [[ $TASK == installing ]]; then
    remove_data || return 1
  else
    REASON='не удалось остановить программы'
    stop_programs || return 1
    start_database "${CURRENT_VERSION:-$NEXT_VERSION}" "${CURRENT_DIGEST:-$NEXT_DIGEST}" || return 1
    change_databases 'не удалось скопировать базу' "$SQL_COPY" || return 1
    TASK=changing
    if ! save_state; then
      # The new version has not begun, so there is nothing to put back.
      TASK=copying
      return 1
    fi
  fi
  bring_up "$NEXT_VERSION" "$NEXT_DIGEST"
}

# From here on it is the current one. Everything before this moment leads back, everything after it forward.
declare_winner() {
  PREVIOUS_VERSION=$CURRENT_VERSION PREVIOUS_DIGEST=$CURRENT_DIGEST
  CURRENT_VERSION=$NEXT_VERSION CURRENT_DIGEST=$NEXT_DIGEST CURRENT_SINCE=$(now)
  NEXT_VERSION='' NEXT_DIGEST='' TASK=start
  save_state && return 0
  load_state
  return 1
}

# remember_failure VERSION DIGEST: the REASON in one line, short enough for "status" and without secrets.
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
  FAILED_VERSION=${1:-неизвестная} FAILED_DIGEST=$2 FAILED_AT=$(now) FAILED_REASON=$reason
  say "Версия ${FAILED_VERSION} не запустилась: $reason"
  save_state
}

update_to() {
  forget_trouble
  NEXT_DIGEST=$1
  has_space || return 1
  if ! prepare_version; then
    if is_machine_to_blame; then
      say "Новая версия подождёт: $REASON"
    else
      remember_failure "$NEXT_VERSION" "$NEXT_DIGEST"
      clean_up
    fi
    return 1
  fi
  if [[ $TASK == reset || (-z $CURRENT_VERSION && -z $VOLUME) ]]; then TASK=installing; else TASK=copying; fi
  if ! save_state; then
    # Nothing has happened yet.
    load_state
    return 1
  fi
  say "Ставлю новую версию $NEXT_VERSION."
  if replace_version && declare_winner; then
    say "Версия $CURRENT_VERSION работает."
    finish_start && return 0
    say "Не удалось убрать лишнее после обновления: $REASON"
    return 1
  fi
  if is_machine_to_blame; then
    say "Версия $NEXT_VERSION подождёт, помешал сервер: $REASON"
  else
    remember_failure "$NEXT_VERSION" "$NEXT_DIGEST"
    show_details
  fi
  go_back || say "Прежняя версия не вернулась: $REASON. Следующий вызов попробует ещё раз."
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

# In every state, also if the stand is stopped or nobody knows any more what works here.
reset() {
  TASK=reset STOPPED='' NEXT_VERSION='' NEXT_DIGEST=''
  save_state || return 1
  say 'Создаю данные стенда заново.'
  recover || return 1
  if [[ -z $CURRENT_VERSION ]]; then
    update --again
    return
  fi
  say "Данные созданы заново, работает версия $CURRENT_VERSION."
}

stop() {
  local list
  local -a ids
  if [[ -z $TASK ]]; then require_installed; fi
  STOPPED=yes
  save_state || return 1
  list=$(find_containers --quiet) || die 'Docker не отвечает'
  mapfile -t ids < <(printf '%s\n' "$list")
  if [[ -n $list ]] && ! run dock stop "${ids[@]}"; then die 'не удалось остановить контейнеры'; fi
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
  # Is there after Docker has not answered, see call_docker.
  DOCKER_AWAY="$HOME_DIR/docker-away"
  readonly HOME_DIR STATE_FILE RELEASES DOCKER_AWAY
  read_settings
  if [[ $1 != status ]]; then
    take_lock "$1"
    mkdir -p -- "$RELEASES" || die "не удалось создать $RELEASES"
    trap 'say "Прервано. Следующий вызов закончит начатое."; exit 143' TERM HUP
    trap 'say "Прервано. Следующий вызов закончит начатое."; exit 130' INT
  fi
  load_state
  if [[ -n $IS_DAMAGED && $1 != reset ]]; then
    # Nobody knows whose database that is, and guessing could cost the data.
    die "файл $STATE_FILE повреждён. Что делать, написано в docs/staging.md"
  fi
  "$@"
}

main "$@"
exit
