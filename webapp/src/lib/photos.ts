// Photos from Unsplash (free licence), hotlinked as Unsplash's guidelines ask, and credited in the footer.
export const ux = (id: string, w = 2000) => `https://images.unsplash.com/${id}?auto=format&fit=crop&q=75&w=${w}`;
export const photos = {
  hero: { id: 'photo-1769882625085-78ab82c65253', by: 'Liana S', url: 'https://unsplash.com/photos/Wz2SRMZKSFk' },
  field: { id: 'photo-1591332502986-b34eafe39abc', by: '光曦 刘', url: 'https://unsplash.com/photos/q-Ljn4rd1cM' },
  sky: { id: 'photo-1710673745279-68e43dac597d', by: 'Julia Eagle', url: 'https://unsplash.com/photos/efDeqlHpUng' },
};
export const bg = (id: string) => ({ backgroundImage: `url("${ux(id)}")` });

