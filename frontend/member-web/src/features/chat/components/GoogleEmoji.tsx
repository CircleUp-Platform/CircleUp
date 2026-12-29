import { Emoji, EmojiStyle } from 'emoji-picker-react';
import type { ReactNode } from 'react';

const EMOJI_SEQUENCE_RE =
  /(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*)/gu;

export function emojiToUnified(emoji: string): string {
  const codepoints: string[] = [];
  for (const ch of Array.from(emoji)) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp !== 0xfe0f) {
      codepoints.push(cp.toString(16));
    }
  }
  return codepoints.join('-');
}

export function GoogleEmoji({ emoji, size = 18 }: { emoji: string; size?: number }) {
  const unified = emojiToUnified(emoji);
  if (!unified) return <>{emoji}</>;
  return (
    <span className="cu-gemoji" aria-label={emoji}>
      <Emoji unified={unified} emojiStyle={EmojiStyle.GOOGLE} size={size} lazyLoad />
    </span>
  );
}

export function renderTextWithGoogleEmojis(text: string, size = 18): ReactNode[] {
  const parts = text.split(EMOJI_SEQUENCE_RE);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (idx % 2 === 1) {
      return <GoogleEmoji key={idx} emoji={part} size={size} />;
    }
    return part;
  });
}
