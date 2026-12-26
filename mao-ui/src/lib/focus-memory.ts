const routeFocusHistory = new Map<string, string[]>()

export function saveRouteFocus(key: string, focusKey: string) {
    const stack = routeFocusHistory.get(key) ?? []
    if (stack[stack.length - 1] !== focusKey) {
        stack.push(focusKey)
    }
    routeFocusHistory.set(key, stack)
}

export function getRouteFocus(key: string): string | null {
    const stack = routeFocusHistory.get(key)
    if (!stack || stack.length === 0) return null
    return stack[stack.length - 1]
}

export function popRouteFocus(key: string): string | null {
    const stack = routeFocusHistory.get(key)
    if (!stack || stack.length === 0) return null
    const popped = stack.pop() ?? null
    if (stack.length === 0) {
        routeFocusHistory.delete(key)
    }
    return popped
}

export function clearRouteFocus(key: string) {
    routeFocusHistory.delete(key)
}
