import { registerSupportedPack, registerSupportedPlatform } from './account.js';
/** Content packs and platforms whose code exists. A non-primary account runs only when both its pack and its platform are listed. */
export function registerSupported() {
 registerSupportedPlatform('threads');
 registerSupportedPlatform('x');
 registerSupportedPack('mimiao-en');
 registerSupportedPack('zibao-en');
 registerSupportedPack('zibao-uk');
}
