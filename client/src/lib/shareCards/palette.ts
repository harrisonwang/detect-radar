import { themeStore } from '../theme.svelte';
import type { RadarGrade } from '../types';

interface SharePalette {
  isLight: boolean;
  bg: string;
  stage: string;
  panel: string;
  panelAlt: string;
  pill: string;
  line: string;
  lineSubtle: string;
  border: string;
  strong: string;
  primary: string;
  secondary: string;
  muted: string;
  dim: string;
  sig: string;
  warn: string;
  leak: string;
  info: string;
  unknown: string;
  sigSoft: string;
  sigBorder: string;
  warnSoft: string;
  warnBorder: string;
  leakSoft: string;
  leakBorder: string;
  infoSoft: string;
  unknownSoft: string;
  barTrack: string;
  gradeHex: Record<RadarGrade, string>;
  radar: {
    dialBg: string;
    ring: string;
    ringSoft: string;
    axis: string;
    tick: string;
    tickCardinal: string;
    origin: string;
    pillBg: string;
    pillBorder: string;
    pillText: string;
    pillTextHint: string;
    connector: string;
    dotRing: string;
    unknownFill: string;
    cleanArc: string;
    cleanTick: string;
  };
  stage3d: {
    grid: string;
    topNeutral: string;
    topSig: string;
    topWarn: string;
    topLeak: string;
    left: string;
    leftStroke: string;
    right: string;
    rightStroke: string;
    screen: string;
    bezel: string;
    bezelStroke: string;
    shadow: string;
    wireBadgeBg: string;
    wireBadgeBorder: string;
    wireBadgeText: string;
    wireMuted: string;
  };
}

const DARK_PALETTE: SharePalette = {
  isLight: false,
  bg: '#09090b',
  stage: '#0d0d10',
  panel: '#111113',
  panelAlt: '#16161a',
  pill: '#18181c',
  line: '#232328',
  lineSubtle: '#1e1e23',
  border: '#2e2e35',
  strong: '#fafafa',
  primary: '#e4e4e7',
  secondary: '#b4b4bc',
  muted: '#8e8e98',
  dim: '#84848f',
  sig: '#46b87f',
  warn: '#d99b38',
  leak: '#e25c5c',
  info: '#6d98c4',
  unknown: '#8e8e98',
  sigSoft: 'rgba(70, 184, 127, 0.14)',
  sigBorder: 'rgba(70, 184, 127, 0.30)',
  warnSoft: 'rgba(217, 155, 56, 0.14)',
  warnBorder: 'rgba(217, 155, 56, 0.30)',
  leakSoft: 'rgba(226, 92, 92, 0.14)',
  leakBorder: 'rgba(226, 92, 92, 0.30)',
  infoSoft: 'rgba(109, 152, 196, 0.16)',
  unknownSoft: '#1c1c20',
  barTrack: '#232328',
  gradeHex: {
    SS: '#46b87f',
    S: '#46b87f',
    A: '#46b87f',
    B: '#d99b38',
    C: '#e25c5c',
    D: '#e25c5c',
    '?': '#8e8e98',
  },
  radar: {
    dialBg: '#111113',
    ring: '#27272d',
    ringSoft: '#1e1e23',
    axis: '#1c1c21',
    tick: '#27272d',
    tickCardinal: '#484852',
    origin: '#63636e',
    pillBg: '#18181c',
    pillBorder: '#2c2c33',
    pillText: '#e4e4e7',
    pillTextHint: '#a1a1aa',
    connector: '#3a3a43',
    dotRing: '#111113',
    unknownFill: '#111113',
    cleanArc: 'rgba(70, 184, 127, 0.52)',
    cleanTick: 'rgba(70, 184, 127, 0.42)',
  },
  stage3d: {
    grid: 'rgba(255, 255, 255, 0.045)',
    topNeutral: '#27272c',
    topSig: '#163024',
    topWarn: '#362714',
    topLeak: '#3a1a1c',
    left: '#1c1c21',
    leftStroke: '#3b3b44',
    right: '#141418',
    rightStroke: '#26262c',
    screen: '#232329',
    bezel: '#16161b',
    bezelStroke: '#4c4c57',
    shadow: 'rgba(0, 0, 0, 0.52)',
    wireBadgeBg: '#16161b',
    wireBadgeBorder: '#2e2e35',
    wireBadgeText: '#b4b4bc',
    wireMuted: '#3f3f48',
  },
};

const LIGHT_PALETTE: SharePalette = {
  isLight: true,
  bg: '#f7f7f8',
  stage: '#f2f2f4',
  panel: '#ffffff',
  panelAlt: '#f5f5f7',
  pill: '#ffffff',
  line: '#e6e6e9',
  lineSubtle: '#ededf0',
  border: '#d8d8de',
  strong: '#111113',
  primary: '#1f1f23',
  secondary: '#4a4a52',
  muted: '#71717a',
  dim: '#8e8e98',
  sig: '#1f7a4c',
  warn: '#9a6016',
  leak: '#c43434',
  info: '#4b6b8a',
  unknown: '#71717a',
  sigSoft: 'rgba(31, 122, 76, 0.09)',
  sigBorder: 'rgba(31, 122, 76, 0.24)',
  warnSoft: 'rgba(154, 96, 22, 0.09)',
  warnBorder: 'rgba(154, 96, 22, 0.24)',
  leakSoft: 'rgba(196, 52, 52, 0.09)',
  leakBorder: 'rgba(196, 52, 52, 0.24)',
  infoSoft: 'rgba(75, 107, 138, 0.12)',
  unknownSoft: '#f2f2f4',
  barTrack: '#e6e6e9',
  gradeHex: {
    SS: '#1f7a4c',
    S: '#1f7a4c',
    A: '#1f7a4c',
    B: '#9a6016',
    C: '#c43434',
    D: '#c43434',
    '?': '#71717a',
  },
  radar: {
    dialBg: '#ffffff',
    ring: '#dcdce0',
    ringSoft: '#e8e8ec',
    axis: '#ededf0',
    tick: '#dcdce0',
    tickCardinal: '#a1a1aa',
    origin: '#71717a',
    pillBg: '#ffffff',
    pillBorder: '#e4e4e7',
    pillText: '#18181b',
    pillTextHint: '#52525b',
    connector: '#d4d4d8',
    dotRing: '#ffffff',
    unknownFill: '#ffffff',
    cleanArc: 'rgba(31, 122, 76, 0.45)',
    cleanTick: 'rgba(31, 122, 76, 0.38)',
  },
  stage3d: {
    grid: 'rgba(17, 17, 19, 0.045)',
    topNeutral: '#ffffff',
    topSig: '#dfeee6',
    topWarn: '#f3e6d0',
    topLeak: '#f7dede',
    left: '#e6e6e9',
    leftStroke: '#a1a1aa',
    right: '#d8d8de',
    rightStroke: '#b4b4bc',
    screen: '#e6e6e9',
    bezel: '#ffffff',
    bezelStroke: '#71717a',
    shadow: 'rgba(17, 17, 19, 0.08)',
    wireBadgeBg: '#ffffff',
    wireBadgeBorder: '#d8d8de',
    wireBadgeText: '#4a4a52',
    wireMuted: '#c4c4cc',
  },
};

export function getSharePalette(): SharePalette {
  return themeStore.isLight ? LIGHT_PALETTE : DARK_PALETTE;
}

export function resolveCanvasColor(tokenOrHex: string, pal: SharePalette = getSharePalette()): string {
  switch (tokenOrHex) {
    case 'var(--sig)': return pal.sig;
    case 'var(--warn)': return pal.warn;
    case 'var(--leak)': return pal.leak;
    case 'var(--info)': return pal.info;
    case 'var(--unknown)': return pal.unknown;
    default: return tokenOrHex.startsWith('var(') ? pal.muted : tokenOrHex;
  }
}
