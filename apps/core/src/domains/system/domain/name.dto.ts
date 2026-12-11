import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** This outpost's name: on the login screen, Home, the browser tab, and on other outposts (sync). */
export class OutpostName {
  /** the name people gave it; the host name until then */
  name!: string;
}

export class RenameRequest {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name!: string;
}
