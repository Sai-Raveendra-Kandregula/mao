export interface MaoEventMap {
  "mao:root-scroll" : {
    scrollTop : number
  };
  "mao:scroll-restore": {
    top: number;
  };
  "mao:carousel-restore": {
    offset: number;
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
  eventArgs?: Omit<CustomEventInit<EventArgs<K>>, "detail">,
  target: EventTarget = window
) {
  const event = new CustomEvent(type, { ...eventArgs, detail });
  target.dispatchEvent(event);
  return event;
}

export function onMaoEvent<K extends keyof MaoEventMap>(
  type: K,
  listener: (event: CustomEvent<MaoEventMap[K]>) => void,
  options?: AddEventListenerOptions | boolean,
  target: EventTarget = window
) {
  const handler: EventListener = (event) => {
    listener(event as CustomEvent<MaoEventMap[K]>);
  };
  target.addEventListener(type, handler, options);
  return () => {
    target.removeEventListener(type, handler, options);
  };
}