export function promptVariantRank(order = [], variant = "") {
  const index = order.indexOf(variant);
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

export function sortPromptVersions(prompts = [], order = []) {
  return prompts
    .map((prompt, sourceIndex) => ({ prompt, sourceIndex }))
    .sort((left, right) => {
      const rankDelta = promptVariantRank(order, left.prompt.variant)
        - promptVariantRank(order, right.prompt.variant);
      return rankDelta || left.sourceIndex - right.sourceIndex;
    })
    .map(({ prompt }) => prompt);
}
