/** What may be wrong between RMS and the till, in the words of the API. */
export const TILL_PROBLEMS = ['no_free_place', 'login_refused', 'till_unavailable', 'till_answer_wrong'] as const;
export type TillProblem = (typeof TILL_PROBLEMS)[number];

export function isTillProblem(state: string): state is TillProblem {
  return TILL_PROBLEMS.some((problem) => problem === state);
}
