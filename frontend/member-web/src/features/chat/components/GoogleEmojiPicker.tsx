import EmojiPicker, {
  EmojiStyle,
  SkinTones,
  SuggestionMode,
  Theme,
  type EmojiClickData,
} from 'emoji-picker-react';
import { useEffect, useState } from 'react';

interface GoogleEmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose?: () => void;
}

function readTheme(): Theme {
  if (typeof document === 'undefined') return Theme.LIGHT;
  return document.documentElement.dataset.theme === 'dark' ? Theme.DARK : Theme.LIGHT;
}

export function GoogleEmojiPicker({ onSelect }: GoogleEmojiPickerProps) {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(readTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const handleClick = (data: EmojiClickData) => {
    onSelect(data.emoji);
  };

  return (
    <div className="cu-emoji-shell" onClick={(e) => e.stopPropagation()}>
      <EmojiPicker
        emojiStyle={EmojiStyle.GOOGLE}
        theme={theme}
        suggestedEmojisMode={SuggestionMode.RECENT}
        defaultSkinTone={SkinTones.NEUTRAL}
        searchPlaceholder="Search emojis..."
        width={336}
        height={390}
        lazyLoadEmojis
        previewConfig={{ showPreview: false }}
        onEmojiClick={handleClick}
      />
    </div>
  );
}
