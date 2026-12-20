import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogURL} from '../lib/catalogURL.ts';
const input = path => new URL('https://example.org/api/stack-catalog/'+path);
for (const path of ['movie/42','tv/2/recommendations','search/movie?query=Am%C3%A9lie','trending/tv/week','genre/movie/list','discover/movie?page=42','discover/tv?with_genres=2,3&sort_by=vote_count.desc']) {
  test(path, () => {
    const url = catalogURL(input(path));
    assert.equal(url.origin,'https://api.themoviedb.org');
    assert.equal(url.pathname,'/3/'+path.split('?')[0]);
    for (const [k,v] of input(path).searchParams) assert.equal(url.searchParams.get(k),v);
  });
}
test('ignore blank searches and out-of-range pages',()=>{
  assert.equal(catalogURL(input('search/tv?query=%20')),null);
  assert.equal(catalogURL(input('discover/movie?page=501')),null);
});
