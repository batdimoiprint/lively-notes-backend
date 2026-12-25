const todosRepository = require("../repositories/todos.repository.js");
const { isValidId } = require("../repositories/repository.util.js");
const { broadcastSyncEvent } = require("./sync.service.js");
const { HttpError } = require("../shared/http-error.js");

async function getAll() {
  return todosRepository.getAll();
}

async function createTodo({ _id, text }) {
  const { todo, created } = await todosRepository.create({ _id, text });
  if (created) {
    await broadcastSyncEvent({ domain: "todos", action: "create", id: todo._id });
  }
  return todo;
}

async function deleteTodo(id) {
  const result = await todosRepository.remove(id);
  if (result.deletedCount > 0) {
    await broadcastSyncEvent({ domain: "todos", action: "delete", id });
  }
  return result;
}

async function updateTodo({ _id, text, completed }) {
  const result = await todosRepository.update(_id, { text, completed });
  if (result.modified === 0) throw new HttpError(404, "Todo not found");
  await broadcastSyncEvent({ domain: "todos", action: "update", id: _id });
  return result;
}

module.exports = {
  getAll,
  createTodo,
  deleteTodo,
  updateTodo,
  isValidId,
};
