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

/** Which till the server works with. The server itself checks the values. */
export function tillVariables(environment: NodeJS.ProcessEnv, trainingTillPort: number): TillVariables {
  const defaults: TillVariables = { TILL_URL: `http://127.0.0.1:${trainingTillPort}`, ...DEFAULTS };
  const given = Object.entries(environment).filter(([name, value]) => Object.hasOwn(defaults, name) && value);
  return { ...defaults, ...Object.fromEntries(given) };
}

/** The training till is a stranger to RMS: it must not see how RMS logs in to a real one. */
export function trainingTillEnvironment(environment: NodeJS.ProcessEnv, port: number): NodeJS.ProcessEnv {
  const others = Object.entries(environment).filter(([name]) => !VARIABLE_OF_TILL.test(name));
  return {
    ...Object.fromEntries(others),
    TRAINING_TILL_PORT: String(port),
    TRAINING_TILL_LOGIN: TRAINING_LOGIN.login,
    TRAINING_TILL_PASSWORD: TRAINING_LOGIN.password,
  };
}
