/** What may go wrong on the way from the till to the page, in the words of the API. */
export const PROBLEMS = ['no_free_place', 'login_refused', 'till_unavailable', 'till_answer_wrong', 'not_saved'] as const;
export type Problem = (typeof PROBLEMS)[number];

export function isProblem(state: string): state is Problem {
  return PROBLEMS.some((problem) => problem === state);
}
