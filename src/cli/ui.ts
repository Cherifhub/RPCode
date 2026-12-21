export interface Ui {
  intro(title: string): void
  task(title: string, fn: () => Promise<string>): Promise<void>
  success(message: string): void
  note(body: string, title?: string): void
  outro(message: string): void
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function createPlainUi(): Ui {
  return {
    intro(title: string): void {
      console.log(title)
    },
    async task(title: string, fn: () => Promise<string>): Promise<void> {
      try {
        const result = await fn()
        console.log(result.length > 0 ? `${title}: ${result}` : title)
      } catch (error) {
        console.log(`${title}: ${errorMessage(error)}`)
        throw error
      }
    },
    success(message: string): void {
      console.log(message)
    },
    note(body: string, title?: string): void {
      console.log(title !== undefined && title.length > 0 ? `${title}:\n${body}` : body)
    },
    outro(message: string): void {
      console.log(message)
    },
  }
}

type ClackModule = typeof import('@clack/prompts')
type Operation = { clack: (module: ClackModule) => void; plain: () => void }

export function createUi(isTty: boolean): Ui {
  if (!isTty) return createPlainUi()

  const plain = createPlainUi()
  const pending: Operation[] = []
  let clack: ClackModule | null = null
  let unavailable = false

  const flush = (): void => {
    const operations = pending.splice(0)
    for (const operation of operations) {
      try {
        if (clack !== null) operation.clack(clack)
        else operation.plain()
      } catch {}
    }
  }

  const ready = import('@clack/prompts')
    .then((module) => {
      clack = module
      flush()
      return module
    })
    .catch(() => {
      unavailable = true
      flush()
      return null
    })

  const run = (operation: Operation): void => {
    if (clack !== null) {
      try {
        operation.clack(clack)
      } catch {}
      return
    }
    if (unavailable) {
      operation.plain()
      return
    }
    pending.push(operation)
  }

  return {
    intro(title: string): void {
      run({ clack: (module) => module.intro(title), plain: () => plain.intro(title) })
    },
    async task(title: string, fn: () => Promise<string>): Promise<void> {
      const module = await ready
      if (module === null) {
        await plain.task(title, fn)
        return
      }

      const spinner = module.spinner()
      spinner.start(title)
      try {
        const result = await fn()
        spinner.stop(result.length > 0 ? `${title}: ${result}` : title)
      } catch (error) {
        spinner.error(`${title}: ${errorMessage(error)}`)
        throw error
      }
    },
    success(message: string): void {
      run({ clack: (module) => module.log.success(message), plain: () => plain.success(message) })
    },
    note(body: string, title?: string): void {
      run({
        clack: (module) => module.note(body, title),
        plain: () => plain.note(body, title),
      })
    },
    outro(message: string): void {
      run({ clack: (module) => module.outro(message), plain: () => plain.outro(message) })
    },
  }
}
