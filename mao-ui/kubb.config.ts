import { adapterOas } from '@kubb/adapter-oas'
import { parserTs } from '@kubb/parser-ts'
import { pluginTs } from '@kubb/plugin-ts'
import { pluginFetch } from '@kubb/plugin-fetch'
import { pluginReactQuery } from '@kubb/plugin-react-query'

export default {
  root: '.',
  input: '../contracts/openapi.yaml',
  output: {
    path: './src/api/generated',
    clean: true,
  },
  adapter: adapterOas(),
  parsers: [parserTs()],
  plugins: [
    pluginTs(),
    pluginFetch(),
    pluginReactQuery({
      hooks: true,
    }),
  ],
}
