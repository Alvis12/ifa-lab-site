import type { ImageMetadata } from 'astro';
import male from '@/assets/members/default-male.png';
import female from '@/assets/members/default-female.png';

/** The picture shown for a member: their own photo, else the stock portrait they were given (`avatar`), else none. */
export function portrait(d: { photo?: ImageMetadata; avatar?: 'male' | 'female' }): { src: ImageMetadata; stock: boolean } | undefined {
  if (d.photo) return { src: d.photo, stock: false };
  if (d.avatar) return { src: d.avatar === 'female' ? female : male, stock: true };
  return undefined;
}
