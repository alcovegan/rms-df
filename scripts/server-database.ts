import { SERVER_ROLE } from '../apps/server/src/database/migrations.ts';

const PASSWORD_VARIABLE = 'DATABASE_APP_PASSWORD';
/** Not a secret, as the one of the owner in compose.yaml: this database is reachable only from this machine. */
const DEVELOPMENT_PASSWORD = 'rms_app';
/** Other characters would have to be normalised before PostgreSQL and its clients agree on them. */
const PLAIN_CHARACTERS = /^[\x21-\x7e]+$/;

/** Password of the role under which the server works. The command that migrates sets it, and the server logs in with it. */
export function readServerPassword(environment: NodeJS.ProcessEnv): string {
  const password = environment[PASSWORD_VARIABLE] || DEVELOPMENT_PASSWORD;
  if (!PLAIN_CHARACTERS.test(password)) {
    throw new Error(`${PASSWORD_VARIABLE}: пароль может состоять только из латинских букв, цифр и знаков без пробелов.`);
  }
  return password;
}

export function serverDatabaseUrl(environment: NodeJS.ProcessEnv, databasePort: number): string {
  return `postgres://${SERVER_ROLE}:${encodeURIComponent(readServerPassword(environment))}@127.0.0.1:${databasePort}/rms`;
}

/** Only the server and the migrations go to the database, so nobody else has to know how. */
export function withoutDatabaseVariables(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { DATABASE_URL: _url, DATABASE_HOST: _host, DATABASE_OWNER_PASSWORD: _owner, [PASSWORD_VARIABLE]: _password, ...rest } = environment;
  return rest;
}
