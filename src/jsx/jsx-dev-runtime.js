import { Fragment, jsxDEV as make } from 'react/jsx-dev-runtime';
import { clean } from './jsx-runtime.js';

export { Fragment };
export const jsxDEV = (type, props, ...rest) => make(type, clean(type, props), ...rest);
