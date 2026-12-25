#!/usr/bin/env bash
# Lets the functions that serve synced domains read and write the SYNC_STATE
# item in lively-notes-settings. Run once with admin AWS credentials, BEFORE
# deploying the DynamoDB-only code. Adds a separate inline policy; existing
# policies are untouched.
set -euo pipefail

POLICY='{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["dynamodb:GetItem", "dynamodb:PutItem"],
    "Resource": "arn:aws:dynamodb:ap-southeast-1:052808603534:table/lively-notes-settings",
    "Condition": {"ForAllValues:StringEquals": {"dynamodb:LeadingKeys": ["SYNC_STATE"]}}
  }]
}'

for role in lively-content-role lively-todos-role lively-calendar-role lively-reminder-role; do
  echo "Granting sync state access to $role"
  aws iam put-role-policy --role-name "$role" \
    --policy-name lively-sync-state --policy-document "$POLICY"
done
