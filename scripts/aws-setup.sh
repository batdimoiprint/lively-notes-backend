#!/usr/bin/env bash
# Creates what the realtime, vault, and EDEN features need on AWS: the WebSocket
# API with its function and connection list, the EDEN table, the routes, and the
# permissions.
#
#   AWS_PROFILE=<admin profile> scripts/aws-setup.sh
#
# Run it BEFORE merging to master. The deploy workflow then puts the code into
# lively-socket-fn, which only holds a placeholder until then. Running it again
# is safe: it creates what is missing and overwrites its own settings.
set -euo pipefail

export AWS_REGION=ap-southeast-1 AWS_PAGER=""
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
HTTP_API=1ai6l6vwae
VAULT_BUCKET=batdimoiprint-memory-vault
CONNECTIONS=lively-notes-socket-connections
EDEN=lively-notes-eden-entries
SOCKET_ROLE=lively-socket-role
SOCKET_FN=lively-socket-fn
SOCKET_API=lively-notes-realtime
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

table_arn() { echo "arn:aws:dynamodb:$AWS_REGION:$ACCOUNT:table/$1"; }

put_policy() { # role, policy name, statements
  aws iam put-role-policy --role-name "$1" --policy-name "$2" \
    --policy-document "{\"Version\": \"2012-10-17\", \"Statement\": [$3]}"
}

# A new table or role takes some seconds until other calls accept it.
retry() {
  for attempt in 1 2 3 4 5 6; do
    "$@" >/dev/null && return
    sleep 5
  done
  return 1
}

add_table() { # table name; its key is "id"
  aws dynamodb describe-table --table-name "$1" >/dev/null 2>&1 && return
  aws dynamodb create-table --table-name "$1" --billing-mode PAY_PER_REQUEST \
    --attribute-definitions AttributeName=id,AttributeType=S \
    --key-schema AttributeName=id,KeyType=HASH \
    --tags Key=project,Value=lively-notes >/dev/null
  aws dynamodb wait table-exists --table-name "$1"
}

echo "Tables: $CONNECTIONS, $EDEN"
add_table "$CONNECTIONS"
if [ "$(aws dynamodb describe-time-to-live --table-name "$CONNECTIONS" \
  --query TimeToLiveDescription.TimeToLiveStatus --output text)" = DISABLED ]; then
  aws dynamodb update-time-to-live --table-name "$CONNECTIONS" \
    --time-to-live-specification Enabled=true,AttributeName=expiresAt >/dev/null
fi
add_table "$EDEN"
retry aws dynamodb update-continuous-backups --table-name "$EDEN" \
  --point-in-time-recovery-specification PointInTimeRecoveryEnabled=true

echo "WebSocket API: $SOCKET_API"
SOCKET_API_ID=$(aws apigatewayv2 get-apis \
  --query "Items[?Name=='$SOCKET_API'].ApiId | [0]" --output text)
if [ "$SOCKET_API_ID" = None ]; then
  SOCKET_API_ID=$(aws apigatewayv2 create-api --name "$SOCKET_API" --protocol-type WEBSOCKET \
    --route-selection-expression '$request.body.action' --tags project=lively-notes \
    --query ApiId --output text)
fi
WS_URL="wss://$SOCKET_API_ID.execute-api.$AWS_REGION.amazonaws.com/prod"

SECRETS='{
  "Effect": "Allow",
  "Action": "ssm:GetParametersByPath",
  "Resource": [
    "arn:aws:ssm:'$AWS_REGION:$ACCOUNT':parameter/lively-notes/prod",
    "arn:aws:ssm:'$AWS_REGION:$ACCOUNT':parameter/lively-notes/prod/*"
  ]
}'
POST_TO_SOCKETS='{
  "Effect": "Allow",
  "Action": "execute-api:ManageConnections",
  "Resource": "arn:aws:execute-api:'$AWS_REGION:$ACCOUNT:$SOCKET_API_ID'/prod/*"
}'
CONNECTION_LIST='{
  "Effect": "Allow",
  "Action": ["dynamodb:Scan", "dynamodb:PutItem", "dynamodb:DeleteItem"],
  "Resource": "'$(table_arn "$CONNECTIONS")'"
}'
SYNC_STATE='{
  "Effect": "Allow",
  "Action": ["dynamodb:GetItem", "dynamodb:PutItem"],
  "Resource": "'$(table_arn lively-notes-settings)'",
  "Condition": {"ForAllValues:StringEquals": {"dynamodb:LeadingKeys": ["SYNC_STATE"]}}
}'

echo "Socket function: $SOCKET_FN"
if ! aws iam get-role --role-name "$SOCKET_ROLE" >/dev/null 2>&1; then
  aws iam create-role --role-name "$SOCKET_ROLE" --tags Key=project,Value=lively-notes \
    --assume-role-policy-document '{
      "Version": "2012-10-17",
      "Statement": [{
        "Effect": "Allow",
        "Principal": {"Service": "lambda.amazonaws.com"},
        "Action": "sts:AssumeRole"
      }]
    }' >/dev/null
  aws iam wait role-exists --role-name "$SOCKET_ROLE"
fi
aws iam attach-role-policy --role-name "$SOCKET_ROLE" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
put_policy "$SOCKET_ROLE" lively-notes-ssm-read "$SECRETS"
put_policy "$SOCKET_ROLE" lively-realtime "$POST_TO_SOCKETS, $CONNECTION_LIST"

if ! aws lambda get-function --function-name "$SOCKET_FN" >/dev/null 2>&1; then
  mkdir "$WORK/lambda"
  echo 'export const handler = async () => ({ statusCode: 503 });' >"$WORK/lambda/socket.mjs"
  (cd "$WORK" && zip -qr placeholder.zip lambda)
  retry aws lambda create-function --function-name "$SOCKET_FN" --runtime nodejs22.x \
    --handler lambda/socket.handler --memory-size 256 --timeout 30 \
    --role "arn:aws:iam::$ACCOUNT:role/$SOCKET_ROLE" --zip-file "fileb://$WORK/placeholder.zip" \
    --environment 'Variables={NODE_ENV=production,SSM_SECRETS_PATH=/lively-notes/prod}' \
    --tags project=lively-notes
  aws lambda wait function-active-v2 --function-name "$SOCKET_FN"
fi
aws lambda add-permission --function-name "$SOCKET_FN" --statement-id apigateway-invoke \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:$AWS_REGION:$ACCOUNT:$SOCKET_API_ID/*" >/dev/null 2>"$WORK/error" ||
  grep -q ResourceConflictException "$WORK/error" || { cat "$WORK/error" >&2; exit 1; }

INTEGRATION=$(aws apigatewayv2 get-integrations --api-id "$SOCKET_API_ID" \
  --query 'Items[0].IntegrationId' --output text)
if [ "$INTEGRATION" = None ]; then
  FUNCTION_ARN="arn:aws:lambda:$AWS_REGION:$ACCOUNT:function:$SOCKET_FN"
  INTEGRATION=$(aws apigatewayv2 create-integration --api-id "$SOCKET_API_ID" \
    --integration-type AWS_PROXY --integration-method POST --integration-uri \
    "arn:aws:apigateway:$AWS_REGION:lambda:path/2015-03-31/functions/$FUNCTION_ARN/invocations" \
    --query IntegrationId --output text)
fi

# jq instead of --query: with text output, the CLI runs a query once per page.
routes() { aws apigatewayv2 get-routes --api-id "$1" --output json; }

add_route() { # API id, route key, integration id
  if ! routes "$1" | jq -e --arg key "$2" 'any(.Items[]; .RouteKey == $key)' >/dev/null; then
    aws apigatewayv2 create-route --api-id "$1" --route-key "$2" \
      --target "integrations/$3" >/dev/null
  fi
}
for route in '$connect' '$disconnect' ping; do add_route "$SOCKET_API_ID" "$route" "$INTEGRATION"; done

# The limit caps the cost when someone floods the address.
if ! aws apigatewayv2 get-stage --api-id "$SOCKET_API_ID" --stage-name prod >/dev/null 2>&1; then
  aws apigatewayv2 create-stage --api-id "$SOCKET_API_ID" --stage-name prod --auto-deploy \
    --default-route-settings ThrottlingRateLimit=20,ThrottlingBurstLimit=40 >/dev/null
fi

echo "Permission to announce changes"
for role in lively-content-role lively-todos-role lively-calendar-role lively-reminder-role \
  lively-settings-role lively-ig-role; do
  put_policy "$role" lively-realtime "$POST_TO_SOCKETS, $CONNECTION_LIST"
  put_policy "$role" lively-sync-state "$SYNC_STATE"
done

echo "Vault and EDEN: /api/vault, /api/eden"
put_policy lively-content-role lively-vault-read '{
  "Effect": "Allow",
  "Action": "s3:ListBucket",
  "Resource": "arn:aws:s3:::'$VAULT_BUCKET'"
}, {
  "Effect": "Allow",
  "Action": "s3:GetObject",
  "Resource": "arn:aws:s3:::'$VAULT_BUCKET'/*"
}'
put_policy lively-content-role lively-eden-entries '{
  "Effect": "Allow",
  "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Scan"],
  "Resource": "'$(table_arn "$EDEN")'"
}'
CONTENT=$(routes "$HTTP_API" | jq -r '.Items[] | select(.RouteKey == "ANY /api/notes").Target')
for route in 'ANY /api/vault/{proxy+}' 'ANY /api/eden' 'ANY /api/eden/{proxy+}'; do
  add_route "$HTTP_API" "$route" "${CONTENT#integrations/}"
done

echo "Function settings"
set_variables() { # function, JSON object with the variables to add
  aws lambda get-function-configuration --function-name "$1" --output json |
    jq --argjson add "$2" '{Variables: (.Environment.Variables + $add)}' >"$WORK/env.json"
  aws lambda update-function-configuration --function-name "$1" \
    --environment "file://$WORK/env.json" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$1"
}
for fn in lively-auth-fn lively-todos-fn lively-calendar-fn lively-reminder-worker \
  lively-settings-fn lively-ig-fn "$SOCKET_FN"; do
  set_variables "$fn" "{\"WS_URL\": \"$WS_URL\"}"
done
set_variables lively-content-fn "{\"WS_URL\": \"$WS_URL\", \"VAULT_S3_BUCKET\": \"$VAULT_BUCKET\"}"

echo "Done. Merge to master to deploy the code."
