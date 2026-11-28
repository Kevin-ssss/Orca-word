import { assert, mockEditorHost, test } from 'orca/testing'

import { getDocumentBundle } from './session'

test('a byte document round-trips through the Orca document session', async () => {
  const host = mockEditorHost(
    { bytes: new Uint8Array([1, 2, 3]) },
    { fileType: 'docx' }
  )
  const bundle = await getDocumentBundle()
  assert.deepEqual([...bundle.firstBytes], [1, 2, 3])
  assert.equal(bundle.fileType, 'docx')
  assert.equal(bundle.readOnly, false)

  bundle.session.change(new Uint8Array([1, 2, 3, 4]))
  await host.flush()

  assert.deepEqual([...(host.bytes ?? new Uint8Array())], [1, 2, 3, 4])
  host.dispose()
})
