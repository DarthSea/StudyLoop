import { z } from 'zod'

// The Site and its embedded panel disallow dynamic code. Use Zod's interpreter from
// the outset so it does not first attempt a blocked code generation probe.
if (import.meta.env.MODE === 'hosted' || import.meta.env.MODE === 'panel') {
  z.config({ jitless: true })
}
