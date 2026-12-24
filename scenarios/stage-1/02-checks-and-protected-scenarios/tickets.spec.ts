import { type Changes, DONE, expect, PROBE, type Sandbox, scenarioText, test, ticketText } from '../../support/sandbox.js';

/**
 * What the status of a ticket promises. The decisions do not say which check keeps the promise, so both checks of a
 * change run here, and one refusal is enough.
 */
const CODE: Changes = { 'apps/server/scenario-change.txt': 'some code\n' };
const NEW_TICKET = '.scratch/probe/issues/04-new-ticket.md';
const NEW_SCENARIOS = 'scenarios/probe/04-new';
const KNOWN_STATUSES = ['needs-triage', 'needs-info', 'ready-for-agent', 'ready-for-human', 'wontfix', 'claimed'];

test.describe.configure({ mode: 'default', timeout: 120_000 });

async function judge(sandbox: Sandbox): Promise<{ isAccepted: boolean; output: string }> {
  const files = await sandbox.run('node', 'checks/protected-files.ts', '--base', 'main', '--head', 'change');
  const scenarios = await sandbox.run('node', 'checks/scenarios.ts', '--base', 'main');
  return {
    isAccepted: files.exitCode === 0 && scenarios.exitCode === 0,
    output: `${files.output}\n${scenarios.output}`,
  };
}

interface TicketCase {
  readonly what: string;
  /** What `main` has before the change. */
  readonly before?: Changes;
  readonly change: Changes;
}

const refused: readonly (TicketCase & { readonly ticket: string })[] = [
  {
    what: 'resolved with an empty box',
    change: { ...CODE, [PROBE.openTicket]: ticketText('resolved', 1), [PROBE.openValue]: DONE },
    ticket: PROBE.openTicket,
  },
  {
    what: 'resolved without scenarios',
    before: { [NEW_TICKET]: ticketText('ready-for-agent') },
    change: { ...CODE, [NEW_TICKET]: ticketText('resolved') },
    ticket: NEW_TICKET,
  },
  {
    what: 'resolved with a folder that has no scenario in it',
    before: { [NEW_TICKET]: ticketText('ready-for-agent'), [`${NEW_SCENARIOS}/helper.ts`]: 'export const answer = 1;\n' },
    change: { ...CODE, [NEW_TICKET]: ticketText('resolved') },
    ticket: NEW_TICKET,
  },
  {
    what: 'resolved without scenarios and without a reason for it',
    before: { [NEW_TICKET]: ticketText('ready-for-agent', 0, 'Без сценариев:') },
    change: { ...CODE, [NEW_TICKET]: ticketText('resolved', 2, 'Без сценариев:') },
    ticket: NEW_TICKET,
  },
  {
    what: 'all boxes ticked, but not resolved',
    change: { ...CODE, [PROBE.openTicket]: ticketText('ready-for-agent', 2) },
    ticket: PROBE.openTicket,
  },
  ...['done', 'closed'].map((word) => ({
    what: `unknown status "${word}"`,
    change: { ...CODE, [PROBE.openTicket]: ticketText(word) },
    ticket: PROBE.openTicket,
  })),
  {
    what: 'opened again by a change with code',
    change: { ...CODE, [PROBE.resolvedTicket]: ticketText('ready-for-agent') },
    ticket: PROBE.resolvedTicket,
  },
  {
    what: 'opened again by a change without code',
    change: { [PROBE.resolvedTicket]: ticketText('ready-for-agent') },
    ticket: PROBE.resolvedTicket,
  },
];
for (const { what, before, change, ticket } of refused) {
  test(`refused: ${what}`, async ({ sandbox }) => {
    if (before) sandbox.commitToMain(before);
    sandbox.commitToChange(change);

    const { isAccepted, output } = await judge(sandbox);

    expect(isAccepted, output).toBe(false);
    expect(output, 'the message names the ticket').toContain(ticket);
  });
}

const accepted: readonly TicketCase[] = [
  {
    what: 'resolved with all boxes ticked and passing scenarios',
    change: { ...CODE, [PROBE.openTicket]: ticketText('resolved'), [PROBE.openValue]: DONE },
  },
  {
    what: 'resolved without scenarios for a reason that main already knows',
    before: { [NEW_TICKET]: ticketText('ready-for-agent', 0, 'Без сценариев: проверяется только на GitHub') },
    change: { ...CODE, [NEW_TICKET]: ticketText('resolved', 2, 'Без сценариев: проверяется только на GitHub') },
  },
  { what: 'one of two boxes ticked', change: { ...CODE, [PROBE.openTicket]: ticketText('claimed', 1) } },
  {
    what: 'every known status of an open ticket',
    change: Object.fromEntries(
      KNOWN_STATUSES.map((status, index) => [`.scratch/words/issues/0${index + 1}-${status}.md`, ticketText(status)]),
    ),
  },
  {
    what: 'an outdated scenario removed while another one stays, the ticket still resolved',
    before: { 'scenarios/probe/01-resolved/outdated.spec.ts': scenarioText(PROBE.resolvedValue) },
    change: { 'scenarios/probe/01-resolved/outdated.spec.ts': null },
  },
];
for (const { what, before, change } of accepted) {
  test(`accepted: ${what}`, async ({ sandbox }) => {
    if (before) sandbox.commitToMain(before);
    sandbox.commitToChange(change);

    const { isAccepted, output } = await judge(sandbox);

    expect(isAccepted, output).toBe(true);
  });
}
