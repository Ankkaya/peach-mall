import request from './request';

export interface UploadRecord {
  id: number;
  userId: number | null;
  username: string | null;
  originalName: string;
  storedName: string;
  bucket: string | null;
  objectKey: string | null;
  url: string | null;
  mimeType: string | null;
  size: number | null;
  module: string | null;
  refId: string | null;
  refType: string | null;
  status: string | null;
  requestId: string | null;
  traceId: string | null;
  createdAt: string;
}

export function getUploadRecords(params: {
  page?: number;
  pageSize?: number;
  userId?: number;
  module?: string;
  refId?: string;
  status?: string;
}) {
  return request.get<{
    list: UploadRecord[];
    total: number;
    page: number;
    pageSize: number;
  }>('/upload-records', { params });
}
