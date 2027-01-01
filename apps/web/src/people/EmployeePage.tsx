import { employeeInAddress } from '@/addresses.ts';
import { decodeId } from '@/lib/decode-id.ts';
import { useAddress } from '@/use-address.ts';

import { LinkPage } from './LinkPage.tsx';
import { PersonFormPage } from './PersonFormPage.tsx';

/** One person: the form, or the link that they have just got. */
export function EmployeePage() {
  const employee = employeeInAddress(useAddress());
  // `App` opens this page only for such an address.
  if (!employee) return undefined;
  const id = employee.id === undefined ? undefined : decodeId(employee.id);
  // Everybody has a page of their own.
  return id !== undefined && employee.isLink ? <LinkPage key={id} id={id} /> : <PersonFormPage key={id ?? ''} id={id} />;
}
