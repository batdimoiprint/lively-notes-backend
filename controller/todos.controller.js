const todosService = require("../service/todos.service");

async function listTodos(req, res, next) {
  try {
    const todos = await todosService.getAll();
    res.status(200).json(todos);
  } catch (err) {
    next(err);
  }
}

async function createTodo(req, res, next) {
  try {
    const { _id, text } = req.body;
    if (_id !== undefined && !todosService.isValidId(_id)) {
      return res.status(400).json({ error: "Invalid Format" });
    }
    if (typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ error: "Text is required" });
    }
    const todo = await todosService.createTodo({ _id, text: text.trim() });
    res.status(201).json(todo);
  } catch (err) {
    next(err);
  }
}

async function deleteTodo(req, res, next) {
  try {
    const resourceId = req.body._id;

    if (!todosService.isValidId(resourceId)) {
      return res.status(400).json({ error: "Invalid Format" });
    }

    const remove = await todosService.deleteTodo(resourceId);

    if (remove.deletedCount === 0) {
      return res.status(404).json({ error: "Todo not found" });
    }

    res.status(200).json(remove);
  } catch (err) {
    next(err);
  }
}

async function updateTodo(req, res, next) {
  try {
    const { _id, text, completed } = req.body;

    if (!todosService.isValidId(_id)) {
      return res.status(400).json({ error: "Invalid Format" });
    }
    if (text === undefined && completed === undefined) {
      return res.status(400).json({ error: "Nothing to update" });
    }
    if (text !== undefined && (typeof text !== "string" || !text.trim())) {
      return res.status(400).json({ error: "Text is required" });
    }
    if (completed !== undefined && typeof completed !== "boolean") {
      return res.status(400).json({ error: "completed must be true or false" });
    }

    const update = await todosService.updateTodo({ _id, text: text?.trim(), completed });
    res.status(200).json(update);
  } catch (error) {
    next(error);
  }
}

module.exports = { listTodos, createTodo, deleteTodo, updateTodo };
