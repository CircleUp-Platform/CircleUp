import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { httpClient } from '../../../shared/api/httpClient';

const MAX_GROUP_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// In-memory cache mapping private group photo URL -> authenticated blob URL.
const blobUrlCache = new Map<string, string>();
const inFlightCache = new Map<string, Promise<string | null>>();

function stripApiPrefix(url: string): string {
  return url.startsWith('/api/') ? url.slice(4) : url;
}

async function fetchAuthenticatedPhotoUrl(photoUrl: string): Promise<string | null> {
  const cached = blobUrlCache.get(photoUrl);
  if (cached) return cached;

  const existing = inFlightCache.get(photoUrl);
  if (existing) return existing;

  const promise = httpClient
    .get<Blob>(stripApiPrefix(photoUrl), { responseType: 'blob' })
    .then((res) => {
      const objectUrl = URL.createObjectURL(res.data);
      blobUrlCache.set(photoUrl, objectUrl);
      inFlightCache.delete(photoUrl);
      return objectUrl;
    })
    .catch(() => {
      inFlightCache.delete(photoUrl);
      return null;
    });

  inFlightCache.set(photoUrl, promise);
  return promise;
}

export function getInitials(name?: string | null): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return 'C';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 1).toUpperCase();
}

export interface GroupPhotoProps {
  photoUrl?: string | null;
  name?: string | null;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Renders a private group photo fetched with the user's Bearer JWT,
 * falling back cleanly to initials when absent or unauthorized.
 */
export function GroupPhoto({ photoUrl, name, size = 40, className, style }: GroupPhotoProps) {
  const [src, setSrc] = useState<string | null>(() =>
    photoUrl ? (blobUrlCache.get(photoUrl) ?? null) : null,
  );
  const [erroredUrl, setErroredUrl] = useState<string | null>(null);
  const errored = Boolean(photoUrl && erroredUrl === photoUrl);

  useEffect(() => {
    if (!photoUrl) return;
    const cached = blobUrlCache.get(photoUrl);
    if (cached) return;
    let cancelled = false;
    void fetchAuthenticatedPhotoUrl(photoUrl).then((resolved) => {
      if (!cancelled) {
        setSrc(resolved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [photoUrl]);

  const resolvedSrc = photoUrl ? (blobUrlCache.get(photoUrl) ?? src) : null;

  const baseStyle: CSSProperties = {
    width: size,
    height: size,
    borderRadius: '50%',
    flexShrink: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    background: 'var(--cu-color-primary-soft, rgba(13, 148, 136, 0.14))',
    color: 'var(--cu-color-text)',
    fontWeight: 700,
    fontSize: Math.max(11, Math.round(size * 0.4)),
    ...style,
  };

  if (resolvedSrc && !errored) {
    return (
      <img
        src={resolvedSrc}
        alt={name || 'Group photo'}
        className={className}
        style={{ ...baseStyle, objectFit: 'cover' }}
        onError={() => setErroredUrl(photoUrl ?? null)}
      />
    );
  }

  return (
    <span className={className} style={baseStyle} aria-hidden="true">
      {getInitials(name)}
    </span>
  );
}

/**
 * Validates and center-crops an image file to a 512x512 square PNG Blob.
 * Re-encoding through canvas also strips any client-side EXIF metadata.
 */
export async function validateAndCropSquareImage(file: File): Promise<Blob> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Only JPG, PNG, and WebP image files are allowed.');
  }
  if (file.size > MAX_GROUP_PHOTO_BYTES) {
    throw new Error('Group photo must be 5 MB or smaller.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unable to decode this image file.'));
    image.src = dataUrl;
  });

  const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = Math.floor(((img.naturalWidth || img.width) - side) / 2);
  const sy = Math.floor(((img.naturalHeight || img.height) - side) / 2);
  const outSize = 512;

  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas is unavailable in this browser.');
  }
  ctx.drawImage(img, sx, sy, side, side, 0, 0, outSize, outSize);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not crop image.'));
      },
      'image/png',
      0.92,
    );
  });
}

export interface GroupPhotoPickerProps {
  currentPhotoUrl?: string | null;
  groupName?: string;
  onChange: (croppedBlob: Blob | null, removeExisting: boolean) => void;
  disabled?: boolean;
}

export function GroupPhotoPicker({
  currentPhotoUrl,
  groupName,
  onChange,
  disabled,
}: GroupPhotoPickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const cropped = await validateAndCropSquareImage(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(cropped));
      setRemoved(false);
      onChange(cropped, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid image file.');
    }
  }

  function handleRemove() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setRemoved(true);
    setError(null);
    onChange(null, true);
  }

  const hasPhoto = Boolean(previewUrl || (!removed && currentPhotoUrl));

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
      {previewUrl ? (
        <img
          src={previewUrl}
          alt="Cropped group photo preview"
          style={{
            width: 68,
            height: 68,
            borderRadius: '50%',
            objectFit: 'cover',
            border: '2px solid var(--cu-color-border)',
            flexShrink: 0,
          }}
        />
      ) : (
        <GroupPhoto
          photoUrl={removed ? null : currentPhotoUrl}
          name={groupName}
          size={68}
          style={{ border: '2px solid var(--cu-color-border)' }}
        />
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="cu-sr-only"
            disabled={disabled}
            onChange={(e) => void handleFileChange(e)}
          />
          <button
            type="button"
            className="cu-btn cu-btn--secondary cu-btn--sm"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {hasPhoto ? 'Change photo' : 'Add photo'}
          </button>
          {hasPhoto && (
            <button
              type="button"
              className="cu-btn cu-btn--ghost cu-btn--sm"
              disabled={disabled}
              onClick={handleRemove}
            >
              Remove
            </button>
          )}
        </div>
        <span style={{ fontSize: '0.75rem', color: 'var(--cu-color-text-muted)' }}>
          JPG, PNG, or WebP · Max 5 MB · Automatically cropped square
        </span>
        {error && (
          <span style={{ fontSize: '0.78rem', color: 'var(--cu-money-negative, #dc2626)' }}>
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
