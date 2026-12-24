import { randomInt } from 'node:crypto';

const WORDS = ('anchor arch atlas basin beacon beam birch bolt brick bridge canal cedar chalk cliff cobalt copper coral '
  + 'delta dome dune ember fern flint forge gable garnet girder granite harbor hazel hinge iron ivory jetty kiln lantern '
  + 'larch ledge lime linden marble mason meadow mortar oak onyx orchard pier pillar pine plaster plaza quarry rafter '
  + 'ridge rivet sand shale slate spire steel stone terrace tide timber tower truss vault viaduct willow zinc').split(' ');

/**
 * Replaces every folder and file name with a random word. The extension stays,
 * because it says what kind of file it is. Names are drawn fresh on every run,
 * so nobody can look one up. The same name always gets the same word within a run.
 */
export function createAnonymizer(pick: (max: number) => number = randomInt): (path: string) => string {
  const names = new Map<string, string>();
  const used = new Set<string>();
  const alias = (name: string) => {
    const known = names.get(name);
    if (known) return known;
    let word = '';
    for (let i = 0; !word || used.has(word); i++) {
      word = WORDS[pick(WORDS.length)]!;
      if (i > 20) word += '-' + (pick(9000) + 1000);
    }
    used.add(word);
    names.set(name, word);
    return word;
  };
  return (path) => {
    const parts = path.split('/');
    const file = parts.pop()!;
    // Keep `.test.ts` as well as `.ts`, but only for well-known shapes.
    const ext = /((\.(test|spec|d|config))?\.[a-z][a-z0-9]{0,5})$/i.exec(file)?.[1] ?? '';
    const stem = file.slice(0, file.length - ext.length);
    return [...parts.map((p) => alias('dir:' + p)), alias('file:' + stem) + ext].join('/');
  };
}
