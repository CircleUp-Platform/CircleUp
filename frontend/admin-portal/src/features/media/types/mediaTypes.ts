export type MediaType = 'IMAGE' | 'VIDEO';
export type UploadStatus = 'PENDING' | 'READY' | 'FAILED';

export const MEDIA_TYPE_OPTIONS: { value: MediaType; label: string }[] = [
  { value: 'IMAGE', label: 'Image' },
  { value: 'VIDEO', label: 'Video' },
];

export const UPLOAD_STATUS_OPTIONS: { value: UploadStatus; label: string }[] = [
  { value: 'READY', label: 'Ready' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'FAILED', label: 'Failed' },
];

export interface AdminMediaItemResponse {
  id: string;
  albumId: string | null;
  groupId: string;
  uploadedBy: string;
  mediaType: MediaType | string;
  originalFilename: string;
  contentType: string;
  fileSizeBytes: number;
  uploadStatus: UploadStatus | string;
  caption: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMediaPageResponse {
  items: AdminMediaItemResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface AdminMediaSummaryResponse {
  totalItems: number;
  readyItems: number;
  pendingItems: number;
  failedItems: number;
  imageCount: number;
  videoCount: number;
  totalStorageBytes: number;
}

export type MediaSortDirection = 'desc' | 'asc';

export interface ListAdminMediaParams {
  groupId?: string;
  uploadedBy?: string;
  mediaType?: MediaType;
  uploadStatus?: UploadStatus;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  size?: number;
  sort?: MediaSortDirection;
}
