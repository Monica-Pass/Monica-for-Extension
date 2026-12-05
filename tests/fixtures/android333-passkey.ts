/** Synthetic material matching Android 333's independent credential-exchange vector. */
export const android333Fields = {
  credBlob: 'AP_-',
  largeBlob: { uncompressedSize: 5, data: 'y0jNyckHAA' },
  hmacCredentials: { algorithm: 'hmac-sha256' as const,
    credWithUV: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8',
    credWithoutUV: 'QEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaW1xdXl8' }
};
export const android333Pkcs8 = 'MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgsloK6aKNvj0CZMYdBdSZs+AUAsFy1t66q4tq5SvyeJahRANCAASlCTbHlIcaKQ2lzoEFhtjkLEO++f3cYq6FMYG7eH3BmuLQPz71FAtWq4z+tIb7oequwhUJL3xos1nA8jFqpkDs';
export const android333Material = 'monica-passkey-blobs-v1:' + android333Pkcs8 + ':' + JSON.stringify(android333Fields);
export const android333CredentialId = 'AAECAwQFBgcICQoLDA0ODw';
export const android333PrfInput = 'oKGio6SlpqeoqaqrrK2ur7CxsrO0tba3uLm6u7y9vr8';
export const android333PrfSecond = 'SL7OONb8mzsRO8wpQgyw9XXCWKg9NzMMJS_1R32uQZo';
export const android333Ciphertext = 'ICnOl_YOr44-wY1IZio6_TWak2RxpktpGV6KeUZqyQ9qb1pe6xnocVbNztLkugfgfpE';
