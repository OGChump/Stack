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
for (const kind of ["movie","tv"]) {
  test(kind+" accepts any or all genres with dates and sorting",()=>{
    for(const selection of ["28|12|80","28,12,80",Array.from({length:20},(_,i)=>i+1).join("|")]){
      const url=catalogURL(input("discover/"+kind+"?sort_by=rating&gte=2020-01-01&with_genres="+encodeURIComponent(selection)));
      assert.equal(url.searchParams.get("with_genres"),selection);
      assert.equal(url.searchParams.get("sort_by"),"vote_average.desc");
      assert.equal(url.searchParams.get((kind==="movie"?"primary_release_date":"first_air_date")+".gte"),"2020-01-01");
    }
  });
}
test("reject invalid mixed or incomplete genre expressions",()=>{
  for(const selection of ["2|3,4","1||2","1|","|2","1.2","-1","0","abc",Array(34).fill("1").join(",")]){
    assert.equal(catalogURL(input("discover/movie?with_genres="+encodeURIComponent(selection))),null);
  }
});
test("runtime lookup requests bounded season batches only",()=>{
 assert.equal(catalogURL(input("tv/123?seasonStart=6")).searchParams.get("append_to_response"),"season/6,season/7,season/8,season/9,season/10");
 for(const path of ["movie/42?seasonStart=1","tv/1?seasonStart=0","tv/1?seasonStart=500","tv/1?seasonStart=1.5"])assert.equal(catalogURL(input(path)),null);
});
