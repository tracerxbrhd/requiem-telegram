#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
if [[ -n ${TGCLOUD_TOKEN:-} ]]; then
  echo 'Unset TGCLOUD_TOKEN before interactive setup.' >&2
  exit 1
fi
mkdir -p .tgcloud
cli=./node_modules/.bin/tgcloud
npm test
if [[ ! -s .tgcloud/credentials ]]; then
  echo 'Вставь CLI Access Token из BotFather → Serverless. Обычный токен бота не подходит.'
  "$cli" login
fi
"$cli" status
read -r -p 'Проверь бота и список изменений. Для публикации введи PUSH: ' confirm
[[ "$confirm" == PUSH ]] || exit 1
"$cli" push
"$cli" webhook
read -r -p 'Адрес Mini App из вывода push (Enter — пропустить): ' app
if [[ -n "$app" ]]; then
  [[ "$app" =~ ^https://app[0-9]+\.tgcloud\.ai/?$ ]] || exit 1
  "$cli" run tasks/store "{app:\"$app\"}"
fi
echo 'Открой /start и подключи бота в автоматизации чатов Telegram.'
echo 'В закрытом форуме на двоих выдай боту управление темами и отправь /bind от своего имени.'
echo 'В личном чате бота выбери «Архив» → «Включить запись».'
