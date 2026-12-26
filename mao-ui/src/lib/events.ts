export interface MaoEventMap {
  "mao:root-scroll" : {
    scrollTop : number
  };
  "mao:close-dialog": undefined;
  "mao:player-back": undefined;
  "mao:request-exit": undefined;
  "mao:unauthorized": undefined;
}

type MaoCustomEventMap = {
  [K in keyof MaoEventMap]: CustomEvent<MaoEventMap[K]>;
};

declare global {
  interface WindowEventMap extends MaoCustomEventMap {}
}

type EventArgs<K extends keyof MaoEventMap> = undefined extends MaoEventMap[K] ? MaoEventMap[K] : MaoEventMap[K];

export function dispatchMaoEvent<K extends keyof MaoEventMap>(
  type: K,
  detail: EventArgs<K>,
  eventArgs ?: Omit<CustomEventInit<EventArgs<K>>, "detail">
) {
    const event = new CustomEvent(type, { ...eventArgs, detail: detail, })
  window.dispatchEvent(event);
  return event
}

export function onMaoEvent<K extends keyof MaoEventMap>(
  type: K,
  listener: (event: CustomEvent<MaoEventMap[K]>) => void,
  options?: AddEventListenerOptions | boolean
) {
  const handler: EventListener = (event) => {
    listener(event as CustomEvent<MaoEventMap[K]>);
  };
  window.addEventListener(type, handler, options);
  return () => {
    window.removeEventListener(type, handler, options);
  };
}