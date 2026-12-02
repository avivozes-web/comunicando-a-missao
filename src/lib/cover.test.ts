import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coverFilename } from './cover.ts'

test('o nome do arquivo da capa usa o título e a extensão da URL', () => {
  assert.equal(
    coverFilename('O Natal foi a maior missão da história', 'https://example.com/capas/abc/thumb.jpg?v=1'),
    'capa-o-natal-foi-a-maior-missao-da-historia.jpg',
  )
  assert.equal(coverFilename('Reel FIMC', 'covers/portal.png'), 'capa-reel-fimc.png')
  assert.equal(coverFilename('   ', 'https://cdn.example/arquivo'), 'capa-capa.jpg')
})
