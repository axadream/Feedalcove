import axe from 'axe-core';

/**
 * Runs axe on one element and returns one line per problem, so a failing test says what to fix.
 * jsdom has no layout: colour contrast and target size are not covered here and need a real browser.
 */
export async function axeProblems(element: Element): Promise<string[]> {
  const { violations } = await axe.run(element, {
    // Do not look inside frames (jsdom loads none); the frame element itself is still checked.
    iframes: false,
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
    rules: { 'color-contrast': { enabled: false }, 'target-size': { enabled: false } },
  });
  return violations.flatMap(({ id, help, nodes }) => nodes.map((node) => `${id}: ${help} | ${node.html}`));
}
