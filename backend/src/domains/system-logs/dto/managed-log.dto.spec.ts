import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { QueryErrorLogDto } from './query-error-log.dto';
import { UpdateErrorStatusDto } from './update-error-status.dto';
import { QueryAccessLogDto } from './query-access-log.dto';
import { QueryJobLogDto } from './query-job-log.dto';
import { QueryAlertDto } from './query-alert.dto';
import { AcknowledgeAlertDto } from './acknowledge-alert.dto';

describe('managed log DTOs', () => {
  it.each([
    [QueryErrorLogDto, { processStatus: 'UNKNOWN' }],
    [QueryAccessLogDto, { method: 'TRACE' }],
    [QueryJobLogDto, { status: 'UNKNOWN' }],
    [QueryAlertDto, { lifecycle: 'UNKNOWN' }],
    [UpdateErrorStatusDto, { processStatus: 'UNKNOWN' }],
    [AcknowledgeAlertDto, { note: 'x'.repeat(1001) }],
  ])('rejects invalid enum or oversized string for %p', async (type, value) => {
    const dto = plainToInstance(type as any, value);
    expect((await validate(dto as object)).length).toBeGreaterThan(0);
  });

  it('accepts bounded filters and valid process states', async () => {
    const errorDto = plainToInstance(QueryErrorLogDto, { processStatus: 'PROCESSING', fingerprint: 'abc' });
    const updateDto = plainToInstance(UpdateErrorStatusDto, { processStatus: 'RESOLVED', processNote: 'fixed' });
    expect(await validate(errorDto)).toHaveLength(0);
    expect(await validate(updateDto)).toHaveLength(0);
  });
});
