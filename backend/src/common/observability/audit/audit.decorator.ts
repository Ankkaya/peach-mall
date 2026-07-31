import { SetMetadata } from '@nestjs/common';
import { AUDIT_METADATA_KEY, AuditMetadata } from './audit.types';

export const Audit = (metadata: AuditMetadata): MethodDecorator & ClassDecorator =>
  SetMetadata(AUDIT_METADATA_KEY, metadata);
