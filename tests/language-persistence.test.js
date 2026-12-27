import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

import { bindSnapshots } from './snapshot-fixture.js';

test('calculator snapshots cannot overwrite or persist the selected interface language', () => {
  let storage = JSON.stringify({'language-select':'zh-Hant','role-current':'12'});
  const fields = {
    'language-select': {id:'language-select',type:'select-one',value:'en'},
    'role-current': {id:'role-current',type:'number',value:''},
  };
  const context = vm.createContext({
    STORAGE_KEY:'calculator',
    localStorage:{getItem:()=>storage,setItem:(_,value)=>{storage=value;}},
    document: { getElementById: id => id === 'calculator-page-content'
      ? { querySelectorAll: () => [fields['role-current']] } : fields[id] },
  });
  bindSnapshots(context);
  for (const language of ['en','zh-Hans','zh-Hant']) {
    fields['language-select'].value=language;
    context.loadAllInputs();
    assert.equal(fields['language-select'].value,language);
    assert.equal(fields['role-current'].value,'12');
  }
  context.saveAllInputs();
  assert.equal(Object.hasOwn(JSON.parse(storage),'language-select'),false);
  assert.equal(JSON.parse(storage)['role-current'],'12');
});
