import { Observable } from 'rxjs';
import { ImportResult } from '../../hr/domain/people-directory.models';
import { Page, PageQuery } from '../../../core/http/page';
import { WorkEntry, WorkInput } from './work.models';

export abstract class WorkRepository {
  /** One page of the master. Search (name, code) and paging happen on the server. */
  abstract list(query: PageQuery): Observable<Page<WorkEntry>>;
  /** Preview of the code the next create will get (not reserved: the server issues it on save). */
  abstract nextCode(): Observable<string>;
  /** Every work (id, code, name), for dropdowns such as the work sheet's "Nature of work". */
  abstract options(): Observable<WorkEntry[]>;
  /** The server issues the code in the same transaction as the insert. */
  abstract create(input: WorkInput): Observable<WorkEntry>;
  /** Renames only: the code is permanent. */
  abstract update(id: string, input: WorkInput): Observable<WorkEntry>;
  /** The Excel template (a Name column). */
  abstract importTemplate(): Observable<Blob>;
  /** Saves every valid row of an Excel file; refused rows come back with a reason. */
  abstract importFile(file: File): Observable<ImportResult>;
}
