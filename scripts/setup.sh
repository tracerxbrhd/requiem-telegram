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
echo 'Открой личный чат со своим ботом и отправь /id.'
read -r -p 'Твой числовой Telegram ID: ' id
[[ "$id" =~ ^[1-9][0-9]{0,15}$ ]] || exit 1
read -r -p "Проверь ID $id. Для привязки единственного владельца введи OWNER: " confirm
[[ "$confirm" == OWNER ]] || exit 1
"$cli" run tasks/owner "{id:$id}"
echo 'Отправь /start боту. Подключи его в автоматизации чатов, выбрав тестовую переписку.'
echo 'В закрытом форуме на двоих выдай боту управление темами и отправь /bind от своего имени.'
echo 'В личном чате бота нажми «Архив» → «Форум» → «Проверить доступ», вернись и выбери «Включить запись».'
