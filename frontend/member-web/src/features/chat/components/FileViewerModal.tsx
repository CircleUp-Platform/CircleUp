import { useEffect, useState } from 'react';
import { chatApi } from '../api/chatApi';
import type { MessageResponse } from '../types/chat';

interface FileViewerModalProps {
  message: MessageResponse;
  objectUrl: string;
  allImages?: Array<{ message: MessageResponse; url: string }>;
  onSelectImage?: (msg: MessageResponse, url: string) => void;
  onClose: () => void;
  onForward: (msg: MessageResponse) => void;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FileViewerModal({
  message,
  objectUrl,
  allImages = [],
  onSelectImage,
  onClose,
  onForward,
}: FileViewerModalProps) {
  const [zoom, setZoom] = useState(1);
  const [pdfPage, setPdfPage] = useState(1);
  const [textBody, setTextBody] = useState<string | null>(null);

  const filename = message.attachmentFilename || 'attachment';
  const mime = (message.attachmentMimeType || '').toLowerCase();
  const isImage = message.messageType === 'IMAGE';
  const isVideo = message.messageType === 'VIDEO';
  const isAudio = message.messageType === 'AUDIO';
  const isPdf = mime === 'application/pdf' || filename.toLowerCase().endsWith('.pdf');
  const isTxt = mime === 'text/plain' || filename.toLowerCase().endsWith('.txt');

  const imgIndex = isImage
    ? allImages.findIndex((i) => i.message.messageId === message.messageId)
    : -1;

  useEffect(() => {
    if (!isTxt || !message.hasPrivateAttachment) return;
    let cancelled = false;
    chatApi
      .fetchAttachmentBlob(message.conversationId, message.messageId)
      .then((blob) => blob.text())
      .then((txt) => {
        if (!cancelled) setTextBody(txt.slice(0, 200_000));
      })
      .catch(() => {
        if (!cancelled) setTextBody('Unable to preview text file.');
      });
    return () => {
      cancelled = true;
    };
  }, [isTxt, message.conversationId, message.messageId, message.hasPrivateAttachment]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (isImage && imgIndex >= 0 && onSelectImage) {
        if (e.key === 'ArrowRight' && imgIndex < allImages.length - 1) {
          const next = allImages[imgIndex + 1];
          setZoom(1);
          onSelectImage(next.message, next.url);
        } else if (e.key === 'ArrowLeft' && imgIndex > 0) {
          const prev = allImages[imgIndex - 1];
          setZoom(1);
          onSelectImage(prev.message, prev.url);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isImage, imgIndex, allImages, onSelectImage, onClose]);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div
      className="cu-viewer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${filename}`}
      onClick={onClose}
    >
      <div className="cu-viewer-topbar" onClick={(e) => e.stopPropagation()}>
        <div className="cu-viewer-title">
          <strong>{filename}</strong>
          {message.attachmentSizeBytes ? (
            <span className="cu-viewer-size">{formatBytes(message.attachmentSizeBytes)}</span>
          ) : null}
        </div>
        <div className="cu-viewer-actions">
          {(isImage || isPdf) && (
            <>
              <button type="button" className="cu-viewer-btn" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
                −
              </button>
              <span className="cu-viewer-size">{Math.round(zoom * 100)}%</span>
              <button type="button" className="cu-viewer-btn" onClick={() => setZoom((z) => Math.min(3, z + 0.25))}>
                +
              </button>
            </>
          )}
          {isPdf && (
            <>
              <button type="button" className="cu-viewer-btn" onClick={() => setPdfPage((p) => Math.max(1, p - 1))}>
                Prev
              </button>
              <span className="cu-viewer-size">p.{pdfPage}</span>
              <button type="button" className="cu-viewer-btn" onClick={() => setPdfPage((p) => p + 1)}>
                Next
              </button>
            </>
          )}
          <button type="button" className="cu-viewer-btn" onClick={() => onForward(message)}>
            Forward
          </button>
          <button type="button" className="cu-viewer-btn" onClick={handleDownload}>
            Download
          </button>
          <button type="button" className="cu-viewer-btn" onClick={onClose} aria-label="Close viewer">
            ✕
          </button>
        </div>
      </div>

      <div className="cu-viewer-stage" onClick={(e) => e.stopPropagation()}>
        {isImage && imgIndex > 0 && onSelectImage && (
          <button
            type="button"
            className="cu-viewer-nav cu-viewer-nav--prev"
            aria-label="Previous image"
            onClick={() => {
              setZoom(1);
              onSelectImage(allImages[imgIndex - 1].message, allImages[imgIndex - 1].url);
            }}
          >
            ‹
          </button>
        )}

        {isImage ? (
          <img
            src={objectUrl}
            alt={filename}
            className="cu-viewer-img"
            style={{ transform: `scale(${zoom})` }}
          />
        ) : isVideo ? (
          <video src={objectUrl} controls autoPlay className="cu-viewer-video" />
        ) : isAudio ? (
          <div className="cu-viewer-card">
            <div style={{ fontSize: '2.5rem' }} aria-hidden="true">🎵</div>
            <strong>{filename}</strong>
            <audio src={objectUrl} controls style={{ width: '100%' }} />
          </div>
        ) : isPdf ? (
          <iframe
            key={`${pdfPage}-${zoom}`}
            src={`${objectUrl}#page=${pdfPage}&zoom=${Math.round(zoom * 100)}`}
            title={filename}
            className="cu-viewer-pdf"
          />
        ) : isTxt ? (
          <pre className="cu-viewer-text">{textBody ?? 'Loading text preview...'}</pre>
        ) : (
          <div className="cu-viewer-card">
            <div style={{ fontSize: '2.5rem' }} aria-hidden="true">📄</div>
            <strong>{filename}</strong>
            <span className="cu-viewer-size">
              {formatBytes(message.attachmentSizeBytes)} · Private file (download to open locally)
            </span>
            <button type="button" className="cu-btn cu-btn--primary" onClick={handleDownload}>
              Download file
            </button>
          </div>
        )}

        {isImage && imgIndex >= 0 && imgIndex < allImages.length - 1 && onSelectImage && (
          <button
            type="button"
            className="cu-viewer-nav cu-viewer-nav--next"
            aria-label="Next image"
            onClick={() => {
              setZoom(1);
              onSelectImage(allImages[imgIndex + 1].message, allImages[imgIndex + 1].url);
            }}
          >
            ›
          </button>
        )}
      </div>
    </div>
  );
}
