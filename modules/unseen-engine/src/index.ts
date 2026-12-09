import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type Box = { x: number; y: number; w: number; h: number };

/** What a piece of text (or code) in the photo looks like. Everything except 'text' counts as personal. */
export type TextKind = 'plate' | 'number' | 'contact' | 'address' | 'code' | 'text';

export type Detection = Box & ({ kind: 'face' } | { kind: TextKind; text: string });

export type PhotoMeta = {
  width: number;
  height: number;
  latitude?: number;
  longitude?: number;
  altitude?: number;
  takenAt?: string;
  make?: string;
  model?: string;
  lens?: string;
  software?: string;
  owner?: string;
  bytes: number;
  tagCount: number;
};

export type Analysis = {
  width: number;
  height: number;
  faces: Detection[];
  texts: Detection[];
  meta: PhotoMeta;
};

export type Region = Box & { shape: 'rect' | 'oval' };

export type Effect = 'blur' | 'pixelate' | 'solid' | 'emoji';

export type RenderOptions = {
  mode: Effect;
  strength: number;
  color?: string;
  emoji?: string;
  maxSize?: number;
  quality?: number;
  format?: 'jpeg' | 'png';
  preview?: boolean;
};

export type Rendered = { uri: string; width: number; height: number; bytes: number };

type Native = {
  analyze(uri: string): Promise<Analysis>;
  render(uri: string, regions: Region[], options: RenderOptions): Promise<Rendered>;
  readMetadata(uri: string): Promise<PhotoMeta>;
  canSaveToGallery(): boolean;
  installedFromPlay(): boolean;
  saveToGallery(fileUri: string): Promise<string>;
  shareMany(fileUris: string[]): Promise<void>;
  clearWorkFiles(): void;
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('UnseenEngine') : null;

function need(): Native {
  if (!native) throw new Error('Unseen needs its own Android build to work.');
  return native;
}

export const engineAvailable = native !== null;

export const analyze = (uri: string) => need().analyze(uri);
export const render = (uri: string, regions: Region[], options: RenderOptions) =>
  need().render(uri, regions, options);
export const installedFromPlay = () => native?.installedFromPlay() ?? false;
export const canSaveToGallery = () => native?.canSaveToGallery() ?? false;
export const saveToGallery = (fileUri: string) => need().saveToGallery(fileUri);
export const shareMany = (fileUris: string[]) => need().shareMany(fileUris);
export const clearWorkFiles = () => native?.clearWorkFiles();
