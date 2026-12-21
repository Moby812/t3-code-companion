export const IMAGE_MIMES=["image/png","image/jpeg","image/gif","image/webp"] as const;
export type ImageMime=typeof IMAGE_MIMES[number];
export const MAX_IMAGE_BYTES=10*1024*1024;
export const MAX_IMAGE_COUNT=8;
export const MAX_IMAGES_BYTES=24*1024*1024;
export type PromptImage={name:string;mimeType:string;bytes:Uint8Array};
