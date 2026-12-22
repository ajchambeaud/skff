import cors from 'cors';
import express from 'express';
import { chatRouter } from './routes/chat';
import { healthRouter } from './routes/health';

export const app = express();

app.use(cors());
app.use(express.json());

app.use('/health', healthRouter);
app.use('/chat', chatRouter);
