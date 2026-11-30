import { assert, test } from 'orca/testing'

import {
  copyName,
  documentFormat,
  documentMime
} from './formats'

test('document formats keep their own MIME and copy suffix', () => {
  assert.equal(documentFormat('docm'), 'docm')
  assert.equal(documentMime('docm'), 'application/vnd.ms-word.document.macroEnabled.12')
  assert.equal(copyName('dotx'), 'Orca Word 副本.dotx')
  assert.equal(documentFormat('doc'), 'doc')
})
