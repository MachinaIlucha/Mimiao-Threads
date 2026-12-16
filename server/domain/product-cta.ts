/** True when the text invites to try Mimiao: a link, the site address, registration, or the trial and first-payment offer. */
export function isProductCta(text: string, category: string): boolean {
  return /https?:|реєструйте|посилання.*профіл|mimiao\.online/iu.test(text)
    || (/спробуйте|першу оплату|14\s?днів|без картки/iu.test(text) && (category === 'product' || /\bMimiao\b|CRM|Міміао/iu.test(text)));
}
/** True when the text names Mimiao or a CRM. Only product posts may do that. */
export function mentionsProduct(text: string): boolean {
  return /mimiao|міміао|(?<!\p{L})(?:crm|срм)(?!\p{L})/iu.test(text);
}
