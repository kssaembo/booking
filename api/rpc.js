import {callGas, createGateway} from '../server/transport.mjs';

export const GET = createGateway(process.env, callGas);
export const POST = GET;
