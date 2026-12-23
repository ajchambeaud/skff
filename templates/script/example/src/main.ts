import { greeting } from './greeting';

async function main() {
  console.log(greeting('{{name}}'));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
