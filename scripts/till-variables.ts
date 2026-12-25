/** Not a secret: the training till is reachable only from this machine. `.env.example` tells it to a person. */
const TRAINING_LOGIN = { login: 'rms', password: 'training' } as const;

const DEFAULTS = {
  TILL_LOGIN: TRAINING_LOGIN.login,
  TILL_PASSWORD: TRAINING_LOGIN.password,
  TILL_TIME_ZONE: 'Europe/Moscow',
  TILL_POLL_SECONDS: '300',
  TILL_RETRY_SECONDS: '60',
} as const;

const VARIABLE_OF_TILL = /^TILL_/;

export type TillVariables = Readonly<Record<'TILL_URL' | keyof typeof DEFAULTS, string>>;

function trainingTillUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/** Whether "pnpm dev" with this `TILL_URL` makes RMS ask the training till. */
export function isTrainingTill(url: string | undefined, port: number): boolean {
  return !url || [trainingTillUrl(port), `http://localhost:${port}`].includes(URL.parse(url)?.origin ?? '');
}

/** Which till the server works with, as if it were a real one. The server itself checks the values. */
export function tillVariables(environment: NodeJS.ProcessEnv, trainingTillPort: number): TillVariables {
  const trainingUrl = trainingTillUrl(trainingTillPort);
  const { TILL_URL: url, TILL_LOGIN: login, TILL_PASSWORD: password } = environment;
  if (url && url !== trainingUrl && !(login && password)) {
    throw new Error(
      'TILL_URL указывает на вашу кассу. Задайте вместе с ним TILL_LOGIN и TILL_PASSWORD, иначе касса получит логин учебной.',
    );
  }
  const defaults: TillVariables = { TILL_URL: trainingUrl, ...DEFAULTS };
  const given = Object.entries(environment).filter(([name, value]) => Object.hasOwn(defaults, name) && value);
  return { ...defaults, ...Object.fromEntries(given) };
}

/** Whoever sells something at the training till looks at RMS right after it. A real till gets its rest. */
const TRAINING_POLL_SECONDS = '15';

/** What the server gets from "pnpm dev". */
export function serverTillVariables(environment: NodeJS.ProcessEnv, trainingTillPort: number): TillVariables {
  const variables = tillVariables(environment, trainingTillPort);
  const isTraining = variables.TILL_URL === trainingTillUrl(trainingTillPort);
  return isTraining && !environment['TILL_POLL_SECONDS'] ? { ...variables, TILL_POLL_SECONDS: TRAINING_POLL_SECONDS } : variables;
}

/** Only the server talks to the till, so nobody else has to know its password. */
export function withoutTillVariables(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(environment).filter(([name]) => !VARIABLE_OF_TILL.test(name)));
}

/** The training till is a stranger to RMS: it must not see how RMS logs in to a real one. */
export function trainingTillEnvironment(environment: NodeJS.ProcessEnv, port: number): NodeJS.ProcessEnv {
  return {
    ...withoutTillVariables(environment),
    TRAINING_TILL_PORT: String(port),
    TRAINING_TILL_LOGIN: TRAINING_LOGIN.login,
    TRAINING_TILL_PASSWORD: TRAINING_LOGIN.password,
  };
}
