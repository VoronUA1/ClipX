export interface PreviewTheme {
  id: string;
  label: string;
  imagePath: string;
  alt: string;
}

/**
 * Official ClipX application theme captures shown in the interactive Hero preview.
 * Order matches the click-to-cycle sequence.
 */
export const PREVIEW_THEMES: readonly PreviewTheme[] = [
  {
    id: 'light',
    label: 'Light',
    imagePath: '/assets/preview-light.png',
    alt: 'ClipX desktop application in the Light theme showing the Downloads library, sidebar navigation, Smart Download button, Converter, Compressor, and Terminal tools',
  },
  {
    id: 'dark',
    label: 'Dark',
    imagePath: '/assets/preview-dark.png',
    alt: 'ClipX desktop application in the Dark theme showing the Downloads library, sidebar navigation, Smart Download button, Converter, Compressor, and Terminal tools',
  },
  {
    id: 'latte',
    label: 'Latte',
    imagePath: '/assets/preview-latte.png',
    alt: 'ClipX desktop application in the Catppuccin Latte theme showing the Downloads library, sidebar navigation, Smart Download button, Converter, Compressor, and Terminal tools',
  },
  {
    id: 'mocha',
    label: 'Mocha',
    imagePath: '/assets/preview-mocha.png',
    alt: 'ClipX desktop application in the Catppuccin Mocha theme showing the Downloads library, sidebar navigation, Smart Download button, Converter, Compressor, and Terminal tools',
  },
  {
    id: 'nord',
    label: 'Nord',
    imagePath: '/assets/preview-nord.png',
    alt: 'ClipX desktop application in the Nord theme showing the Downloads library, sidebar navigation, Smart Download button, Converter, Compressor, and Terminal tools',
  },
  {
    id: 'tokyonight',
    label: 'Tokyo Night',
    imagePath: '/assets/preview-tokyonight.png',
    alt: 'ClipX desktop application in the Tokyo Night theme showing the Downloads library, sidebar navigation, Smart Download button, Converter, Compressor, and Terminal tools',
  },
  {
    id: 'gruvbox-light',
    label: 'Gruvbox Light',
    imagePath: '/assets/preview-gruvbox-light.png',
    alt: 'ClipX desktop application in the Gruvbox Light theme showing the Downloads library, sidebar navigation, Smart Download button, Converter, Compressor, and Terminal tools',
  },
  {
    id: 'gruvbox-dark',
    label: 'Gruvbox Dark',
    imagePath: '/assets/preview-gruvbox-dark.png',
    alt: 'ClipX desktop application in the Gruvbox Dark theme showing the Downloads library, sidebar navigation, Smart Download button, Converter, Compressor, and Terminal tools',
  },
];
