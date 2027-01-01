/** The hill lists, which the app fetches as a file of its own, read straight in for the tests. */
import rows from '../src/engine/hills.json';
import { useHills, type HillRow } from '../src/engine/hills';

useHills(rows as HillRow[]);
