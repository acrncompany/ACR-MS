import { Observable } from 'rxjs';
import { CodeFormatEntry, CodeFormatInput } from './code-format.models';

export abstract class CodeFormatRepository {
  abstract list(): Observable<CodeFormatEntry[]>;
  /** Changes the format for codes issued from now on; existing codes never change. */
  abstract save(key: string, input: CodeFormatInput): Observable<void>;
  /** Back to the built-in default. */
  abstract reset(key: string): Observable<void>;
}
