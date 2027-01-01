import { useState } from 'react';
import { z } from 'zod';

import { type Grouping, GROUPINGS } from '../addresses.ts';
import { openStorage, readStored, writeStored } from '../lib/storage.ts';

const KEY = 'rms:venues_by';
const USUAL: Grouping = 'city';
const storage = openStorage('localStorage');

/** What the venues are divided by, as it was chosen last in this browser. */
export function useWantedGrouping(): readonly [Grouping, (grouping: Grouping) => void] {
  const [wanted, setWanted] = useState(() => readStored(storage, KEY, z.enum(GROUPINGS)) ?? USUAL);
  const want = (grouping: Grouping): void => {
    writeStored(storage, KEY, grouping);
    setWanted(grouping);
  };
  return [wanted, want];
}
