#!/bin/bash

# Paths below are relative to this script, so it runs from any directory
cd "$(dirname "$0")" || exit 1

# Function for upsert of design & other configuration docs
upsert_doc() {
  DB=$1
  DOC_NAME=$2
  DOC_LOC=$3
  # Default method is PUT, fourth argument overrides
  METHOD=${4:-"PUT"}
  DOC=$(curl $COUCHURL/$DB/$DOC_NAME)
  # If DOC includes a rev then it exists so we need to update
  # Otherwise we simply insert
  if [[ $DOC == *rev* ]]; then
    DOC_REV=$(echo $DOC | jq -r '. | ._rev')
    curl -H 'Content-Type: application/json' -X $METHOD $COUCHURL/$DB/$DOC_NAME?rev=$DOC_REV -d $DOC_LOC
  else
    curl -H 'Content-Type: application/json' -X $METHOD $COUCHURL/$DB/$DOC_NAME -d $DOC_LOC
  fi
}

# Function to add databases
insert_dbs() {
  DBS=$1
  for DB in "${DBS[@]}"
  do
    curl -X PUT $COUCHURL/$DB
  done
}

set_couch_per_user() {
  CONFIGURATION=$(curl "$COUCHURL/configurations/_all_docs?include_docs=true")
  CODE=$(echo $CONFIGURATION | jq -rj '.["rows"][0]["doc"]["code"] // empty')
  HEXCODE=$(echo $CODE | tr -d \\n | hexdump -v -e '/1 "%02x"')
  upsert_doc _node/nonode@nohost/_config couch_peruser/database_prefix '"userdb-'$HEXCODE'-"'
  upsert_doc _node/nonode@nohost/_config couch_peruser/delete_dbs '"true"'
  upsert_doc _node/nonode@nohost/_config couch_peruser/enable '"true"'
}

# Options are -u for username -w for passWord and -p for port number
while getopts "u:w:p:h:" option; do
  case $option in
    u) COUCHUSER=${OPTARG};;
    w) COUCHPASSWORD=${OPTARG};;
    p) PORT=${OPTARG};;
    h) HOST=${OPTARG};;
  esac
done

if [ -z "$HOST" ]
then
  HOST=127.0.0.1
fi

# Default port for CouchDB accessed from host machine is 2200
PORT=${PORT:-2200}
if [ -z "$COUCHUSER" ]
then
  COUCHURL=http://$HOST:$PORT
else
  COUCHURL=http://$COUCHUSER:$COUCHPASSWORD@$HOST:$PORT
fi

# Reads one JSON file to update multiple databases
# JSON file needs a 'dbName' field with a string and
# a 'json' field with the JSON to be updated
multi_db_update() {
  DOC_LOC=$1
  DOC_NAME=$2
  INPUTS=$(echo $DOC_LOC | jq -c '.[]')
  for i in $INPUTS
  do
    JSON=$(echo $i | jq -c '. | .json' )
    DB_NAME=$(echo $i | jq -r '. | .dbName')
    upsert_doc $DB_NAME $DOC_NAME $JSON
  done
}

add_security_admin_roles() {
  JSON=$1
  ROLE_NAME=$2
  NEW_DOCS=$(echo $(<$JSON) | jq '.[].json.admins.roles += ["'$ROLE_NAME'"]')
  echo $NEW_DOCS | jq -c '.'
}


DBS=(
  # CouchDB standard databases
  "_users"
  "_replicator"
  "_global_changes"
  # Planet app databases
  "meetups"
  "resources"
  "courses"
  "certifications"
  "exams"
  "nations"
  "communityregistrationrequests"
  "feedback"
  "resource_activities"
  "configurations"
  "login_activities"
  "notifications"
  "ratings"
  "shelf"
  "submissions"
  "courses_progress"
  "attachments"
  "send_items"
  "teams"
  "tablet_users"
  "child_users"
  "replicator_users"
  "admin_activities"
  "child_statistics"
  "tags"
  "apk_logs"
  "hubs"
  "achievements"
  "myplanet_activities"
  "news"
  "parent_users"
  "team_activities"
  "tasks"
  "health"
  "messages"
  "course_activities"
  "search_activities"
  "community_meetups"
  "chat_history"
  "keys"
  "challenges"
  "challenge_progress"
  "survey_analyses"
)

insert_dbs $DBS
# Create design documents
node ./design/create-design-docs.js
# Add or update design docs
upsert_doc nations _design/nation-validators @./design/nations/nation-validators.json
upsert_doc resources _design/resources @./design/resources/resources-design.json
upsert_doc health _design/health @./design/health/health-design.json
upsert_doc _users _design/_auth @./design/users/_auth.json
upsert_doc resource_activities _design/resource_activities @./design/activities/activities-design.json
upsert_doc login_activities _design/login_activities @./design/activities/activities-design.json
upsert_doc courses_progress _design/courses_progress @./design/courses-progress/courses-progress-design.json
upsert_doc submissions _design/surveyData @./design/submissions/submissions-design.json
upsert_doc challenges _design/challenges @./design/challenges/challenges-design.json
upsert_doc challenge_progress _design/challenge_progress @./design/challenge-progress/challenge-progress-design.json
upsert_doc chat_history _design/chat_history @./design/chat-history/chat-history-design.json

# Insert indexes
# Note indexes will not overwrite if fields value changes, so make sure to remove unused indexes after changing
upsert_doc login_activities _index '{"index":{"fields":[{"loginTime":"desc"}]},"name":"time-index"}' POST
upsert_doc notifications _index '{"index":{"fields":[{"time":"desc"}]},"name":"time-index"}' POST
upsert_doc ratings _index '{"index":{"fields":[{"item":"desc"}]},"name":"parent-index"}' POST
upsert_doc feedback _index '{"index":{"fields":[{"openTime":"desc"}]},"name":"time-index"}' POST
upsert_doc communityregistrationrequests _index '{"index":{"fields":[{"createdDate":"desc"}]},"name":"time-index"}' POST
upsert_doc resources _index '{"index":{"fields":[{"title":"asc"}]},"name":"time-index"}' POST
upsert_doc news _index '{"index":{"fields":[{"time":"desc"}]},"name":"time-index"}' POST
upsert_doc tags _index '{"index":{"fields":[{"name":"asc"}]},"name":"name-index"}' POST
upsert_doc team_activities _index '{"index":{"fields":[{"time":"desc"}]},"name":"time-index"}' POST
upsert_doc apk_logs _index '{"index":{"fields":["time"]},"name":"time-index"}' POST
upsert_doc chat_history _index '{"index":{"fields":[{"user":"asc"}]},"name":"user-index"}' POST
upsert_doc submissions _index '{"index":{"fields":["user.name","type","status"]},"name":"user-type-status-index"}' POST
upsert_doc submissions _index '{"index":{"fields":["parent._id"]},"name":"parent-index"}' POST
upsert_doc courses_progress _index '{"index":{"fields":["userId","courseId"]},"name":"user-course-index"}' POST
upsert_doc login_activities _index '{"index":{"fields":["user","loginTime"]},"name":"user-time-index"}' POST
upsert_doc resource_activities _index '{"index":{"fields":["user","time"]},"name":"user-time-index"}' POST
upsert_doc ratings _index '{"index":{"fields":["user.name","type"]},"name":"user-type-index"}' POST
upsert_doc teams _index '{"index":{"fields":["docType","userPlanetCode","userId"]},"name":"membership-index"}' POST

SECURITY=$(add_security_admin_roles ./design/security-update/security-update.json manager)
multi_db_update $SECURITY _security
# Provider keys and survey analyses are for server admins (the gateway) only: not in security-update.json, which makes managers database admins
upsert_doc keys _security '{"admins":{"names":[],"roles":[]},"members":{"names":[],"roles":["_admin"]}}'
upsert_doc survey_analyses _security '{"admins":{"names":[],"roles":[]},"members":{"names":[],"roles":["_admin"]}}'
set_couch_per_user
# Increase session timeout
upsert_doc _node/nonode@nohost/_config couch_httpd_auth/timeout '"2400"'
# Increse http request size for large attachments
upsert_doc _node/nonode@nohost/_config httpd/max_http_request_size '"1073741824"'
# Increse replication timeout
upsert_doc _node/nonode@nohost/_config replicator/connection_timeout '"300000"'

# Make user database public
upsert_doc _node/nonode@nohost/_config couch_httpd_auth/users_db_public '"true"'
# Specify user public fields (note: adding spaces to string breaks upsert_doc)
upsert_doc _node/nonode@nohost/_config couch_httpd_auth/public_fields '"name,firstName,middleName,lastName,roles,isUserAdmin,joinDate,email,phoneNumber,gender,planetCode,parentCode,language,birthDate,level,birthplace"'
