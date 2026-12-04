export function approvesReview(text) {
  return /^(?:yes(?:[, ]+\s*(?:approve(?: it)?|confirm|do it|go ahead|please))?|proceed|accept|go ahead|approve(?: this| action| transaction| it)?|confirm(?: this)?|continue)[.!]?$/i.test(text.trim());
}

export function requestsFreshQuote(text) {
  return /^(?:(?:please |can (?:you|i) (?:get |see )?|get (?:me )?|give me |show (?:me )?)?(?:a |the )?(?:fresh|new|updated|latest) (?:quote|qoute|price)|(?:refresh|update|retry) (?:the |my |that |this )?(?:quote|qoute|price)|(?:re)?quote (?:it|again))(?: please)?[?.!]?$/i.test(text.trim());
}
