import { useState } from 'react'
export function useStructure(entities, choose, clear) {
  const [today, time] = useState(false),
    [history, write] = useState([{}]),
    [message, say] = useState(''),
    [dragging, drag] = useState(null)
  const parents = history.at(-1)
  const parent = (id) => (today ? -1 : (parents[id] ?? -1))
  const name = (id) => (id === -1 ? 'Northwind Group' : entities[id].name)
  function allowed(id, next) {
    if (today || id === null || parent(id) === next) return false
    for (let x = next; x !== -1; x = parent(x)) if (x === id) return false
    return true
  }
  function move(id, next) {
    if (!allowed(id, next)) {
      say('Choose a different parent outside this branch.')
      return
    }
    write([...history, { ...parents, [id]: next }])
    choose(id)
    clear()
    say(name(id) + ' → ' + name(next) + ' · Proposal only')
  }
  function drop(id) {
    return {
      draggable: !today && id !== -1,
      onDragStart: (e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', name(id))
        drag(id)
      },
      onDragEnd: () => drag(null),
      onDragOver: (e) => {
        if (allowed(dragging, id)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }
      },
      onDrop: (e) => {
        e.preventDefault()
        if (dragging !== null) move(dragging, id)
        drag(null)
      },
      'data-receive': allowed(dragging, id),
    }
  }
  return {
    today,
    time: (t) => {
      time(t)
      say('')
    },
    drop,
    parent,
    move,
    name,
    allowed,
    canUndo: !today && history.length > 1,
    undo: () => {
      write(history.slice(0, -1))
      say('Last move undone')
      clear()
    },
    message,
  }
}
