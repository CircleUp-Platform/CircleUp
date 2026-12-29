import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { emojiToUnified, GoogleEmoji } from '../components/GoogleEmoji';

describe('GoogleEmoji', () => {
  it('preserves FE0F variation selector in unified codepoints', () => {
    expect(emojiToUnified('❤️')).toBe('2764-fe0f');
    expect(emojiToUnified('☺️')).toBe('263a-fe0f');
    expect(emojiToUnified('✌️')).toBe('270c-fe0f');
    expect(emojiToUnified('☝️')).toBe('261d-fe0f');
    expect(emojiToUnified('👍')).toBe('1f44d');
    expect(emojiToUnified('😂')).toBe('1f602');
  });

  it('falls back to normal text emoji when image fails to load', () => {
    const { container } = render(<GoogleEmoji emoji="❤️" size={28} />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    fireEvent.error(img!);
    expect(screen.getByText('❤️')).toBeInTheDocument();
  });
});
