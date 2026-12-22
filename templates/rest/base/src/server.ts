import { app } from './app';

const port = Number(process.env.PORT) || 3000;

app.listen(port, (error) => {
  // Express passes startup failures (such as a port already in use) to this callback.
  if (error) throw error;
  console.log(`Server listening on http://localhost:${port}`);
});
