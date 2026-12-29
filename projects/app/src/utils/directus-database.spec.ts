import { describe, expect, it } from 'vitest';

import { directusImageError, directusVolumeError, withoutUnchangedDatabase } from './directus-database';

describe('database settings of a Directus service', () => {
  it.each([undefined, null, '', 'postgis/postgis:13-master', 'postgis/postgis:17-3.7'])(
    'accepts the image %p',
    (databaseImage) => {
      expect(directusImageError({ databaseImage })).toBeUndefined();
    },
  );

  it.each(['postgres:17', 'postgis/postgis:18-3.7', 'postgis/postgis:17-3.7\nx: y', 'postgis/postgis:latest'])(
    'rejects the image %p',
    (databaseImage) => {
      expect(directusImageError({ databaseImage })).toBeDefined();
    },
  );

  it('asks for a volume with another major version and for an image with a volume', () => {
    expect(directusVolumeError({ databaseImage: 'postgis/postgis:17-3.7' })).toBeDefined();
    expect(directusVolumeError({ databaseVolume: 'database17' })).toBeDefined();
    expect(
      directusVolumeError({ databaseImage: 'postgis/postgis:17-3.7', databaseVolume: 'database17' }),
    ).toBeUndefined();
    expect(directusVolumeError({ databaseImage: 'postgis/postgis:17-3.7', databaseVolume: 'uploads' })).toBeDefined();
    expect(directusVolumeError({})).toBeUndefined();
  });

  it('sends the settings only when the user changed them', () => {
    const type = 'DIRECTUS';
    const initial = { databaseImage: null, databaseVolume: null };
    expect(withoutUnchangedDatabase({ databaseImage: null, databaseVolume: '', name: 'a', type }, initial)).toEqual({
      name: 'a',
      type,
    });
    expect(withoutUnchangedDatabase({ databaseImage: 'x', databaseVolume: 'y', type }, initial)).toEqual({
      databaseImage: 'x',
      databaseVolume: 'y',
      type,
    });
    expect(
      withoutUnchangedDatabase(
        { databaseImage: '', databaseVolume: 'y', type },
        { databaseImage: 'x', databaseVolume: 'y' },
      ),
    ).toEqual({ databaseImage: null, type });
  });

  it('sends the settings only for Directus', () => {
    const initial = { databaseImage: 'x', databaseVolume: 'y' };
    expect(withoutUnchangedDatabase({ type: 'ADMINER' }, initial)).toEqual({ type: 'ADMINER' });
    expect(withoutUnchangedDatabase({ databaseImage: 'z', databaseVolume: '', type: 'ADMINER' }, initial)).toEqual({
      type: 'ADMINER',
    });
  });
});
